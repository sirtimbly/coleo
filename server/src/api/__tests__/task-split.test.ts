import { afterEach, beforeEach, expect, test } from "bun:test";
import { Hono } from "hono";
import { initDatabase } from "../../db";
import { createSqliteBrainDb } from "../../db/brain-db-adapter";
import { generateTaskDetermination } from "../../brain/prompt-generator";
import { createTasksRoutes } from "../routes/tasks";
import { formatErrorResponse } from "../middleware/error";
import type { Database } from "bun:sqlite";
import type { SplitTaskRequest, SplitTaskResult } from "../../types/task-split";

let db: Database;
const app = new Hono<{ Variables: { db: Database } }>();
app.use("*", async (c, next) => { c.set("db", db); await next(); });
app.route("/tasks", createTasksRoutes());
app.onError((err, c) => formatErrorResponse(c, err));
beforeEach(async () => {
	db = await initDatabase(":memory:");
	db.run(`INSERT INTO arms(id,name,domain,harness,status,current_task_id) VALUES ('arm','Arm','dev','test','busy','original')`);
	db.run(`INSERT INTO tasks(id,subject,description,status,assigned_to,phase) VALUES ('original','Import','Ship it','in_progress','arm','Delivery')`);
	db.run(`INSERT INTO arm_state_machine(arm_id,state,current_task_id,last_event_at,state_entered_at)
		VALUES ('arm','working','original',datetime('now'),datetime('now'))`);
});
afterEach(() => db.close());

function piece(key: string, relation: SplitTaskRequest["tasks"][number]["relation"], depends_on: string[] = []) {
	return { key, subject: key, description: `Implement ${key}`, relation, depends_on, acceptanceCriteria: ["Verified"],
		outputs: [key], context: "Import feature" };
}
function submit(tasks: ReturnType<typeof piece>[], preparedBy = "arm"): Promise<Response> {
	return Promise.resolve(app.request("/tasks/original/split", { method: "POST",
		body: JSON.stringify({ preparedBy, request_id: "import-split", tasks }) }));
}
const parent = () => db.query("SELECT status, assigned_to, dependency_blocked FROM tasks WHERE id='original'").get();

test("a mixed split yields the original, preserves provenance, and gates the new work in both directions", async () => {
	const plan = [piece("tests", "blocks_parent", ["parser"]), piece("guide", "after_parent"), piece("parser", "independent")];
	const response = await submit(plan);
	expect(response.status).toBe(201);
	const result = await response.json() as SplitTaskResult;
	expect(result.parentReleased).toBe(true);
	const [tests, guide, parser] = result.tasks;
	expect(result.tasks.map(task => task.key)).toEqual(["tests", "guide", "parser"]);
	expect(parent()).toEqual({ status: "pending", assigned_to: null, dependency_blocked: 1 });
	expect(db.query("SELECT status, current_task_id FROM arms").get()).toEqual({ status: "idle", current_task_id: null });
	expect(db.query("SELECT state, current_task_id FROM arm_state_machine").get()).toEqual({ state: "idle", current_task_id: null });
	expect(db.query("SELECT COUNT(*) AS n FROM tasks WHERE source_ref='original' AND phase='Delivery' AND status='draft'").get()).toEqual({ n: 3 });
	expect(db.query("SELECT depends_on_task_id FROM task_dependencies WHERE task_id='original'").all())
		.toEqual([{ depends_on_task_id: tests!.id }]);

	const retry = await submit(plan);
	expect(retry.status).toBe(200);
	expect(await retry.json()).toEqual(result);
	expect((await submit([piece("different", "independent")])).status).toBe(409);
	const activate = async (id: string) => (await app.request(`/tasks/handoff/${id}/activate`, { method: "POST" })).status;
	expect(await activate(guide!.handoffId)).toBe(409);
	expect(await activate(tests!.handoffId)).toBe(409);
	expect(await activate(parser!.handoffId)).toBe(200);
	db.run("UPDATE tasks SET status='completed' WHERE id=?", [parser!.id]);
	expect(await activate(tests!.handoffId)).toBe(200);
	const context = { projectRoot: ".", coleoDir: ".", db: createSqliteBrainDb(db) };
	expect((await generateTaskDetermination(context)).task?.id).toBe(tests!.id);
	db.run("UPDATE tasks SET status='completed' WHERE id=?", [tests!.id]);
	expect((await generateTaskDetermination(context)).task?.id).toBe("original");
	db.run("UPDATE tasks SET status='completed' WHERE id='original'");
	expect(await activate(guide!.handoffId)).toBe(200);
});

test("independent work and downstream follow-ups leave the active assignment in place", async () => {
	const response = await submit([piece("parallel", "independent"), piece("later", "after_parent")]);
	expect(response.status).toBe(201);
	expect((await response.json()).parentReleased).toBe(false);
	expect(parent()).toEqual({ status: "in_progress", assigned_to: "arm", dependency_blocked: 0 });
});

test("foreign assignments, missing references, duplicate keys, and cycles leave no partial split", async () => {
	expect((await submit([piece("a", "independent")], "other")).status).toBe(409);
	for (const plan of [
		[piece("a", "independent", ["missing"])],
		[piece("a", "independent"), piece("a", "independent")],
		[piece("a", "blocks_parent", ["b"]), piece("b", "after_parent")],
		[piece("a", "independent", ["b"]), piece("b", "independent", ["a"])],
	]) expect((await submit(plan)).status).toBe(400);
	db.exec("CREATE TRIGGER fail_second BEFORE INSERT ON tasks WHEN NEW.subject='b' BEGIN SELECT RAISE(ABORT,'test'); END");
	expect((await submit([piece("a", "blocks_parent"), piece("b", "independent")])).status).toBe(500);
	expect(db.query("SELECT COUNT(*) AS n FROM tasks").get()).toEqual({ n: 1 });
	for (const table of ["task_handoffs", "task_dependencies", "task_splits"]) {
		expect(db.query(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
	}
	expect(parent()).toEqual({ status: "in_progress", assigned_to: "arm", dependency_blocked: 0 });
});
