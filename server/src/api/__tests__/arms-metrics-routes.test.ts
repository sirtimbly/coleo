import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createArmsRoutes } from "../routes/arms";
import { MIGRATION_074_ARM_LAUNCH_USAGE } from "../../db/migrations/arm-launch-usage";
import { MIGRATION_075_ARM_SESSION_USAGE } from "../../db/migrations/arm-session-usage";
import { MIGRATION_077_ARM_LAUNCH_PRICING } from "../../db/migrations/arm-launch-pricing";
import { getArmClient, setArmClient } from "../arm-client-registry";
import type { ArmClient } from "../../nats/arm-client";
import { recordMessageMetrics } from "../arm-metrics";
import { estimateLaunchCost } from "../subscription-cost";
import { parseOpenRouterPricingCatalog, resolveOpenRouterPricing } from "../../lib/openrouter-pricing";

function createTestDb(): Database {
	const db = new Database(":memory:");
	db.exec(`
		CREATE TABLE arms (
			id TEXT PRIMARY KEY,
			pid INTEGER, session_id TEXT,
			host TEXT, agent_id TEXT, model TEXT, provider TEXT, harness TEXT,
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
	`);

	const now = new Date();
	const nowIso = now.toISOString();
	const older = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
	const newer = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
	db.run(
		"INSERT INTO arms (id, current_context_used, context_budget, total_tokens, total_cost, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		["arm-1", 321, 50000, 1_000, 2.5, nowIso],
	);

	db.run(
		"INSERT INTO arm_metric_history (arm_id, timestamp, context_used, context_budget, total_tokens, total_cost) VALUES (?, ?, ?, ?, ?, ?)",
		["arm-1", older, 100, 50000, 100, 0.5],
	);
	db.run(
		"INSERT INTO arm_metric_history (arm_id, timestamp, context_used, context_budget, total_tokens, total_cost) VALUES (?, ?, ?, ?, ?, ?)",
		["arm-1", newer, 200, 50000, 200, 1.0],
	);
	db.run(
		"INSERT INTO arm_message_metrics (arm_id, message_id, timestamp, context_used, input_tokens, output_tokens, reasoning_tokens, cache_read_tokens, cache_write_tokens, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		["arm-1", "message-1", older, 100, 10, 20, 2, 4, 1, 0.25],
	);
	db.run(
		"INSERT INTO arm_message_metrics (arm_id, message_id, timestamp, context_used, input_tokens, output_tokens, reasoning_tokens, cache_read_tokens, cache_write_tokens, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		["arm-1", "message-2", newer, 200, 8, 12, 4, 6, 2, 0.50],
	);

	return db;
}

describe("arms metric history routes", () => {
	let db: Database;
	let app: Hono<{ Variables: { db: Database } }>;

	beforeEach(() => {
		db = createTestDb();
		db.exec(MIGRATION_077_ARM_LAUNCH_PRICING);
		app = new Hono<{ Variables: { db: Database } }>();
		app.use("*", async (c, next) => {
			c.set("db", db);
			return next();
		});
		app.route("/api/arms", createArmsRoutes());
	});

	afterEach(() => {
		db.close();
	});

	it("keeps the remote subscription estimate after stop and discards it on a different launch", async () => {
		const dir = await mkdtemp(join(tmpdir(), "launch-pricing-"));
		const previousDir = process.env.COLEO_DIR;
		const previousClient = getArmClient();
		try {
			process.env.COLEO_DIR = dir;
			await mkdir(join(dir, "cache"));
			await writeFile(join(dir, "cache", "openrouter-pricing-v2.json"), JSON.stringify({
				fetchedAt: new Date().toISOString(), models: [{ id: "fixture/model", input: 2, output: 4 }],
			}));
			setArmClient({ getOpenCodeProviders: async () => ({ data: { providers: [
				{ id: "fixture", connected: true, authMethod: "oauth" },
			] } }) } as unknown as ArmClient);
			db.exec(`UPDATE arms SET pid=12, session_id='s', host='remote', agent_id='remote-agent',
				harness='opencode-api', provider='fixture', model='model', total_cost=0, total_tokens=69`);
			db.exec(MIGRATION_074_ARM_LAUNCH_USAGE);
			db.exec(MIGRATION_075_ARM_SESSION_USAGE);
			const usage = async () => (await app.request("/api/arms/arm-1/launch-usage")).json();
			const live = await usage();
			expect(live.estimate.model).toBe("fixture/model");
			db.exec("UPDATE arms SET pid=NULL, session_id=NULL, agent_id=NULL, host=NULL");
			setArmClient(null);
			expect(await usage()).toEqual(live);
			db.exec("UPDATE arms SET pid=13, session_id='new', host='another-host', agent_id='another-agent'");
			db.exec("UPDATE arms SET total_tokens=70");
			expect(await usage()).toEqual({ tokens: 1, cost: 0 });
		} finally {
			setArmClient(previousClient);
			if (previousDir === undefined) delete process.env.COLEO_DIR;
			else process.env.COLEO_DIR = previousDir;
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("prices only this launch, using cache, reasoning, per-request tiers and missing checkpoint tokens", () => {
		const rates = resolveOpenRouterPricing(parseOpenRouterPricingCatalog({ data: [{
			id: "openai/example", pricing: {
				prompt: "0.000002", completion: "0.00001", input_cache_read: "0.0000001", input_cache_write: "0.000003",
				overrides: [{ min_prompt_tokens: 16, prompt: "0.000004", completion: "0.000015" }],
			},
		}] }), "openai", "example")!;
		db.exec(MIGRATION_074_ARM_LAUNCH_USAGE);
		db.exec(MIGRATION_075_ARM_SESSION_USAGE);
		db.exec("ALTER TABLE arm_session_usage ADD COLUMN token_breakdown TEXT");
		db.exec("UPDATE arm_message_metrics SET session_id = 'current' WHERE message_id = 'message-2'");
		db.exec("INSERT INTO arm_session_usage VALUES ('arm-1','current',42,0,'[8,12,4,16,2]')");
		// Latest step: 8 input + 6 reads + 2 writes qualifies for tier 16; extra 10 reads use base rates.
		const expected = (8 * 4 + 16 * 15 + 6 * 0.1 + 2 * 3 + 10 * 0.1) / 1_000_000;
		expect(estimateLaunchCost(db, "arm-1", 42, 32, rates)).toBeCloseTo(expected, 12);
		expect(estimateLaunchCost(db, "arm-1", 52, 32, rates)).toBeNull();
	});

	it("counts each completed message once across sessions within a launch, starting over on relaunch", async () => {
		db.exec("UPDATE arms SET pid = 11, session_id = 'current', total_tokens = 69, total_cost = 0.75");
		db.exec("UPDATE arm_message_metrics SET session_id = CASE message_id WHEN 'message-1' THEN 'old' ELSE 'current' END");
		db.exec(MIGRATION_074_ARM_LAUNCH_USAGE);
		db.exec(MIGRATION_075_ARM_SESSION_USAGE);
		db.exec("ALTER TABLE arm_session_usage ADD COLUMN token_breakdown TEXT");
		async function usage() {
			const response = await app.request("/api/arms/arm-1/launch-usage");
			expect(response.status).toBe(200);
			return response.json();
		}
		expect(await usage()).toEqual({ tokens: 32, cost: 0.5 });
		// A provider checkpoint includes one completion missed while disconnected.
		const checkpoint = { sessionID: "current", tokens: { input: 40, output: 2 }, cost: 0.75 };
		recordMessageMetrics(db, "arm-1", "session.usage.updated", checkpoint);
		recordMessageMetrics(db, "arm-1", "session.usage.updated", checkpoint);
		expect(await usage()).toEqual({ tokens: 42, cost: 0.75 });
		db.exec("UPDATE arms SET session_id = 'next' WHERE id = 'arm-1'");
		const completed = { part: { type: "step-finish", sessionID: "next", messageID: "message-3",
			tokens: { input: 10, output: 3, reasoning: 2, cache: { read: 4, write: 1 } }, cost: 0.125 } };
		for (let i = 0; i < 2; i++) recordMessageMetrics(db, "arm-1", "message.part.updated", completed);
		expect(await usage()).toEqual({ tokens: 62, cost: 0.875 });
		db.exec("UPDATE arms SET pid = NULL, session_id = NULL");
		db.exec("UPDATE arms SET pid = 12, session_id = 'fresh'");
		expect(await usage()).toEqual({ tokens: 0, cost: 0 });
		recordMessageMetrics(db, "arm-1", "message.part.updated", {
			part: { ...completed.part, sessionID: "fresh", messageID: "message-4" },
		});
		expect(await usage()).toEqual({ tokens: 20, cost: 0.125 });
	});

	it("returns context history ordered and windowed", async () => {
		const response = await app.request(
			"http://coleo.test/api/arms/arm-1/context-history?windowMs=1200000",
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			armId: string;
			windowMs: number;
			samples: Array<{ timestamp: string; used: number; budget: number }>;
		};
		expect(body.armId).toBe("arm-1");
		expect(body.samples).toHaveLength(2);
		expect(body.samples[0]!).toMatchObject({ used: 100, budget: 50000 });
		expect(body.samples[1]!).toMatchObject({ used: 200, budget: 50000 });
		expect(body.samples[0]!.timestamp < body.samples[1]!.timestamp).toBe(true);
		expect(body.windowMs).toBe(1200000);
	});

	it("falls back to current arm row when context snapshots are missing", async () => {
		db.run("DELETE FROM arm_metric_history");
		const current = db.query("SELECT updated_at as updatedAt FROM arms WHERE id = 'arm-1'").get() as {
			updatedAt: string;
		};
		const response = await app.request("http://coleo.test/api/arms/arm-1/context-history");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			armId: string;
			samples: Array<{ timestamp: string; used: number; budget: number }>;
		};
		expect(body.armId).toBe("arm-1");
		expect(body.samples).toHaveLength(1);
		expect(body.samples[0]!).toMatchObject({ used: 321, budget: 50000, timestamp: current.updatedAt });
	});

	it("returns message-level cost history ordered and tokenized", async () => {
		const response = await app.request(
			"http://coleo.test/api/arms/arm-1/cost-history?windowMs=1200000",
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			armId: string;
			samples: Array<{
				timestamp: string;
				cost: number;
				tokens: number;
				messageId: string;
			}>;
		};
		expect(body.armId).toBe("arm-1");
		expect(body.samples).toHaveLength(2);
		expect(body.samples[0]!).toMatchObject({ messageId: "message-1", cost: 0.25, tokens: 37 });
		expect(body.samples[1]!).toMatchObject({ messageId: "message-2", cost: 0.5, tokens: 32 });
		expect(new Date(body.samples[0]!.timestamp).getTime() < new Date(body.samples[1]!.timestamp).getTime()).toBe(true);
	});
});
