import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";

import { recordMessageMetrics, recordMetricSnapshot } from "../arm-metrics";
import { normalizeV2Event } from "../../harness/opencode-v2-events";
import { MIGRATION_075_ARM_SESSION_USAGE } from "../../db/migrations/arm-session-usage";

function createDb(): Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE arms (
      id TEXT PRIMARY KEY,
      session_id TEXT,
      current_context_used INTEGER NOT NULL DEFAULT 0,
      context_budget INTEGER NOT NULL DEFAULT 300000,
      total_tokens INTEGER DEFAULT 0,
      total_cost REAL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE arm_metric_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      arm_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      context_used INTEGER NOT NULL,
      context_budget INTEGER NOT NULL,
      total_tokens INTEGER NOT NULL,
      total_cost REAL NOT NULL
    );
    CREATE TABLE arm_message_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      arm_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      session_id TEXT,
      timestamp TEXT NOT NULL,
      context_used INTEGER NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      reasoning_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      cache_write_tokens INTEGER NOT NULL,
      cost REAL NOT NULL,
      UNIQUE (arm_id, message_id)
    );
    INSERT INTO arms (id, updated_at) VALUES ('arm-1', '2026-01-01T00:00:00.000Z');
  `);
  db.exec("CREATE TABLE arm_launch_usage_baselines (arm_id TEXT PRIMARY KEY)");
  db.exec(MIGRATION_075_ARM_SESSION_USAGE);
  db.exec("ALTER TABLE arm_session_usage ADD COLUMN token_breakdown TEXT");
  return db;
}

describe("arm message metrics", () => {
  it("records V2 step usage once per assistant message and ignores cumulative session updates", () => {
    const db = createDb();
    try {
      const now = new Date().toISOString();
      const data = {
        sessionID: "session-2", assistantMessageID: "msg-2", cost: 0.125,
        tokens: { input: 10, output: 3, reasoning: 2, cache: { read: 7, write: 1 } },
      };
      const event = normalizeV2Event({ type: "session.step.ended", data }, new Map());
      recordMessageMetrics(db, "arm-1", event.type, event.properties!, now);
      recordMessageMetrics(db, "arm-1", event.type, { ...event.properties, _timestamp: now }, now);
      recordMessageMetrics(db, "arm-1", "session.usage.updated", { ...data, cost: 99 }, now);
      recordMessageMetrics(db, "arm-1", "message.part.updated", {
        part: { ...data, type: "step-finish", id: "v1-part", messageID: "v1-message" },
      }, now);
      expect(db.query("SELECT message_id, session_id, context_used, cost FROM arm_message_metrics").all())
        .toEqual([{ message_id: "msg-2", session_id: "session-2", context_used: 23, cost: 0.125 }]);
      expect(db.query("SELECT context_used, total_tokens, total_cost FROM arm_metric_history").all())
        .toEqual([{ context_used: 23, total_tokens: 23, total_cost: 0.125 }]);
    } finally {
      db.close();
    }
  });
  it("updates context and cost idempotently from completed assistant messages", () => {
    const db = createDb();
    const now = Date.now();
    const completedAt = new Date(now).toISOString();
    const data = {
      info: {
        id: "message-1",
        role: "assistant",
        sessionID: "session-1",
        time: { completed: completedAt },
        cost: 0.25,
        tokens: {
          input: 100,
          output: 20,
          reasoning: 5,
          cache: { read: 30, write: 2 },
        },
      },
    };

    recordMessageMetrics(db, "arm-1", "message.updated", data, completedAt);
    recordMessageMetrics(db, "arm-1", "message.updated", data, new Date(now + 1_000).toISOString());

    const arm = db.query(
      "SELECT current_context_used as contextUsed, total_tokens as totalTokens, total_cost as totalCost FROM arms WHERE id = 'arm-1'",
    ).get() as { contextUsed: number; totalTokens: number; totalCost: number };
    expect(arm).toEqual({ contextUsed: 157, totalTokens: 157, totalCost: 0.25 });
    expect((db.query("SELECT COUNT(*) as count FROM arm_message_metrics").get() as { count: number }).count).toBe(1);
    expect((db.query("SELECT COUNT(*) as count FROM arm_metric_history").get() as { count: number }).count).toBe(1);
    db.close();
  });

  it("does not snapshot unchanged metrics", () => {
    const db = createDb();
    const now = Date.now();
    recordMetricSnapshot(db, "arm-1", new Date(now).toISOString());
    recordMetricSnapshot(db, "arm-1", new Date(now + 1_000).toISOString());
    expect((db.query("SELECT COUNT(*) as count FROM arm_metric_history").get() as { count: number }).count).toBe(1);
    db.close();
  });

  it("retains context telemetry for the seven-day selectable range", () => {
    const db = createDb();
    const now = Date.now();
    db.run(
      `INSERT INTO arm_metric_history
       (arm_id, timestamp, context_used, context_budget, total_tokens, total_cost)
       VALUES ('arm-1', ?, 10, 100000, 10, 0), ('arm-1', ?, 20, 100000, 20, 0)`,
      [
        new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString(),
        new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
      ],
    );
    db.run("UPDATE arms SET current_context_used = 30, total_tokens = 30 WHERE id = 'arm-1'");

    recordMetricSnapshot(db, "arm-1", new Date(now).toISOString());

    const timestamps = db.query(
      "SELECT timestamp FROM arm_metric_history WHERE arm_id = 'arm-1' ORDER BY timestamp",
    ).all() as Array<{ timestamp: string }>;
    expect(timestamps).toHaveLength(2);
    expect(timestamps[0]?.timestamp).toBe(new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString());
    db.close();
  });
});
