import { createHash } from "node:crypto";
import { HttpError } from "../middleware/error";
import { createPreparedTask } from "./task-handoff";
import type { Database } from "bun:sqlite";
import type { SplitTaskRequest, SplitTaskResult } from "../../types/task-split";

/** Include the parent in cycle checks: a blocking piece cannot wait on a follow-up of the parent. */
function dependencyOrder(tasks: SplitTaskRequest["tasks"]): string[] {
	const graph = new Map(tasks.map(task => [task.key, [...task.depends_on]]));
	if (graph.size !== tasks.length) throw HttpError.badRequest("Each split task needs a unique key");
	const parent = ""; // User keys are nonempty.
	graph.set(parent, tasks.filter(t => t.relation === "blocks_parent").map(t => t.key));
	for (const task of tasks) {
		if (task.relation === "after_parent") graph.get(task.key)!.push(parent);
	}
	const visiting = new Set<string>();
	const ordered = new Set<string>();
	function visit(key: string): void {
		if (ordered.has(key)) return;
		if (visiting.has(key)) throw HttpError.badRequest("Split would create a task dependency cycle");
		const prerequisites = graph.get(key);
		if (!prerequisites) throw HttpError.badRequest(`Unknown split task key: ${key}`);
		visiting.add(key);
		prerequisites.forEach(visit);
		visiting.delete(key);
		ordered.add(key);
	}
	for (const key of graph.keys()) visit(key);
	ordered.delete(parent);
	return [...ordered];
}

export function splitTask(db: Database, parentId: string, input: SplitTaskRequest): { result: SplitTaskResult; replay: boolean } {
	const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
	return db.transaction(() => {
		const prior = db.query<{ request_hash: string; result: string }, [string, string]>(
			"SELECT request_hash, result FROM task_splits WHERE parent_id=? AND request_id=?",
		).get(parentId, input.request_id);
		if (prior) {
			if (prior.request_hash !== hash) throw new HttpError(409, "This request_id was used for a different split");
			return { result: JSON.parse(prior.result) as SplitTaskResult, replay: true };
		}
		const parent = db.query<{ assigned_to: string | null; status: string; phase: string | null }, [string]>(
			"SELECT assigned_to, status, phase FROM tasks WHERE id=?",
		).get(parentId);
		if (!parent) throw HttpError.notFound(`Task not found: ${parentId}`);
		if (parent.assigned_to !== input.preparedBy || !["claimed", "in_progress"].includes(parent.status)) {
			throw new HttpError(409, "Split requires a confirmed, active assignment to the requesting arm");
		}

		const pieces = new Map(input.tasks.map(t => [t.key, t]));
		const children = new Map<string, SplitTaskResult["tasks"][number]>();
		let parentReleased = false;
		for (const key of dependencyOrder(input.tasks)) {
			const { relation, depends_on, key: childKey, ...preparation } = pieces.get(key)!;
			const dependencies = depends_on.map(prerequisite => children.get(prerequisite)!.id);
			if (relation === "after_parent") dependencies.push(parentId);
			const { task, handoff } = createPreparedTask(db, {
				...preparation, sourceRef: parentId, preparedBy: input.preparedBy, dependencies,
			}, "proposal");
			if (parent.phase) db.run("UPDATE tasks SET phase=? WHERE id=?", [parent.phase, task.id]);
			if (relation === "blocks_parent") {
				db.run("INSERT INTO task_dependencies(task_id, depends_on_task_id, auto_detected) VALUES (?, ?, 0)", [parentId, task.id]);
				parentReleased = true;
			}
			children.set(key, { key: childKey, id: task.id, handoffId: handoff.id });
		}
		if (parentReleased) {
			const now = new Date().toISOString();
			db.run(`UPDATE tasks SET status='pending', dependency_blocked=1, assigned_to=NULL, claimed_at=NULL,
				started_at=NULL, assigned_arms='[]', consensus_status=NULL, updated_at=? WHERE id=?`, [now, parentId]);
			db.run("DELETE FROM task_arm_consensus WHERE task_id=?", [parentId]);
			db.run(`UPDATE arms SET current_task_id=NULL, current_task_subject=NULL,
				status=CASE WHEN status IN ('busy','running') THEN 'idle' ELSE status END, updated_at=?
				WHERE id=? AND current_task_id=?`, [now, input.preparedBy, parentId]);
			db.run(`UPDATE arm_state_machine SET current_task_id=NULL, current_task_subject=NULL, task_assigned_at=NULL,
				state_entered_at=CASE WHEN state IN ('task_assigned','working','completing') THEN ? ELSE state_entered_at END,
				state=CASE WHEN state IN ('task_assigned','working','completing') THEN 'idle' ELSE state END
				WHERE arm_id=? AND current_task_id=?`, [now, input.preparedBy, parentId]);
		}
		const result = { parentId, parentReleased, tasks: input.tasks.map(t => children.get(t.key)!) };
		db.run("INSERT INTO task_splits(parent_id, request_id, request_hash, result) VALUES (?, ?, ?, ?)",
			[parentId, input.request_id, hash, JSON.stringify(result)]);
		return { result, replay: false };
	}).immediate();
}
