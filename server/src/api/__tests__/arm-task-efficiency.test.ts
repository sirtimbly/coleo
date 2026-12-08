import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, it } from "bun:test";
import { readArmTaskEfficiency } from "../arm-task-efficiency";
import { MIGRATION_077_ARM_MESSAGE_RUN } from "../../db/migrations/arm-message-run";

let db: Database;
beforeEach(() => {
  db = new Database(":memory:");
  db.exec(`
    CREATE TABLE arm_runs(id TEXT, arm_id TEXT, work_kind TEXT, work_id TEXT, status TEXT, started_at TEXT, ended_at TEXT);
    CREATE TABLE entity_status_history(id INTEGER PRIMARY KEY, entity_type TEXT, entity_id TEXT, status TEXT, changed_at TEXT);
    CREATE TABLE arms(id TEXT, current_task_id TEXT, current_bug_id TEXT);
    CREATE TABLE arm_message_metrics(id INTEGER PRIMARY KEY, arm_id TEXT, timestamp TEXT, input_tokens INTEGER,
      output_tokens INTEGER, reasoning_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER, cost REAL);
    INSERT INTO arms VALUES ('a',NULL,NULL);
  `);
  db.exec(MIGRATION_077_ARM_MESSAGE_RUN);
});
afterEach(() => db.close());

const time = (n: number) => new Date(n * 1000).toISOString();
function task(id: string, start: number, end: number | null, status = "completed", work = id) {
  db.run("INSERT INTO arm_runs VALUES (?, 'a', 'task', ?, ?, ?, ?)", [id, work, status, time(start), end && time(end)]);
}
function usage(at: number, tokens: number, cost: number) {
  db.run(`INSERT INTO arm_message_metrics (arm_id,timestamp,input_tokens,output_tokens,reasoning_tokens,
    cache_read_tokens,cache_write_tokens,cost) VALUES ('a',?,?,0,0,0,0,?)`, [time(at), tokens, cost]);
}

it("takes medians of task totals, including real zeros but excluding absent usage and unsuccessful attempts", () => {
  task("first", 0, 10);
  task("second", 10, 30, "cancelled");
  db.run("INSERT INTO entity_status_history VALUES (1,'task','second','completing',?), (2,'task','second','completed',?)",
    [time(30), time(50)]);
  task("outlier", 40, 4000);
  task("empty", 5000, 5040);
  task("abandoned", 5100, 5200, "cancelled");
  usage(2, 0, 0);
  usage(10, 10, 0.1);
  usage(29, 30, 0.2);
  usage(120, 5000, 200);
  usage(5120, 9000, 900);
  const stats = readArmTaskEfficiency(db, "a");
  expect(stats).toMatchObject({ completedTasks: 4, measuredTasks: 3, medianTimeMs: 30_000, medianTokens: 40 });
  expect(stats.medianCost).toBeCloseTo(0.30);
  expect(readArmTaskEfficiency(db, "other")).toMatchObject({ completedTasks: 0, medianTokens: null, medianCost: null });
});

it("uses explicit task focus during overlap and omits ambiguous usage rather than charging it twice", () => {
  task("a1", 0, null, "running", "task-1");
  task("a2", 5, null, "running", "task-2");
  db.exec("UPDATE arms SET current_task_id='task-1'");
  usage(6, 100, 0);
  db.run("UPDATE arm_runs SET ended_at=?,status='completed' WHERE id='a1'", [time(10)]);
  db.exec("UPDATE arms SET current_task_id=NULL");
  task("a3", 12, 18);
  usage(15, 999, 4);
  db.run("UPDATE arm_runs SET ended_at=?,status='completed' WHERE id='a2'", [time(20)]);
  const stats = readArmTaskEfficiency(db, "a", {
    input: 2, output: 10, estimated: true, matchedModel: "openai/test", source: "openrouter", fetchedAt: time(0),
  });
  expect(stats).toMatchObject({ completedTasks: 3, measuredTasks: 1, medianTokens: 100,
    medianCost: 0.0002, estimateModel: "openai/test" });
});

it("counts retries toward the same completed task, excluding unassigned time and usage", () => {
  task("retry-1", 0, 12, "failed", "one");
  task("retry-2", 100, 120, "completed", "one");
  usage(3, 100, 1);
  usage(50, 10000, 50);
  usage(110, 30, 2);
  expect(readArmTaskEfficiency(db, "a")).toMatchObject({
    completedTasks: 1, measuredTasks: 1, medianTimeMs: 32_000, medianTokens: 130, medianCost: 3,
  });
});
