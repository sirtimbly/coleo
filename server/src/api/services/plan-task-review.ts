import { createHash } from "node:crypto";
import { relative } from "node:path";
import { findPlanFiles, parsePlanFile, planSnapshotHash, tasksToDatabaseFormat } from "../../brain/plan-parser";
import { generateKeyBetween } from "../../lib/fractional-indexing";
import { HttpError } from "../middleware/error";
import type { Database } from "bun:sqlite";
import type { AcceptedPlan, PlanReviewTask, PlanTaskReview } from "../../shared/plan-task-review";
import type { WorkspaceAccess } from "../../workspace";

type PlannedTask = ReturnType<typeof tasksToDatabaseFormat>[number];
interface QueueTask extends PlanReviewTask {
  uid: string | null;
  updated: string;
}

async function readPlan(workspace: WorkspaceAccess) {
  const paths = await findPlanFiles(workspace.root, workspace);
  const files = await Promise.all(paths.map(path => parsePlanFile(path, workspace)));
  if (!files.length || files.some(file => file.errors.length)) {
    throw new HttpError(409, "Open the project plan and use Save & check before reviewing tasks.");
  }
  const hash = planSnapshotHash(paths.map((path, i) => ({ path: relative(workspace.root, path), hash: files[i]!.fileHash })));
  return { hash, tasks: tasksToDatabaseFormat(files.flatMap(file => file.tasks)) };
}

function readQueue(db: Database): QueueTask[] {
  const rows = db.query<Omit<QueueTask, "active"> & { active: number }, []>(`
    SELECT id, subject, status, source_type AS source, plan_line_uid AS uid, updated_at AS updated,
      (assigned_to IS NOT NULL OR status IN ('claimed','in_progress','completing')
       OR id IN (SELECT current_task_id FROM arms WHERE current_task_id IS NOT NULL AND status IN ('busy','running'))
       OR id IN (SELECT current_task_id FROM arm_state_machine WHERE current_task_id IS NOT NULL
         AND state NOT IN ('idle','stopped','error'))) AS active
    FROM tasks ORDER BY id`).all();
  return rows.map(row => ({ ...row, active: Boolean(row.active) && row.status !== "completed" }));
}

function compare(planned: PlannedTask[], queue: QueueTask[]) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  const byUid = new Map(queue.filter(task => task.uid).map(task => [task.uid, task]));
  const byId = new Map(queue.map(task => [task.id, task]));
  const bySubject = new Map<string, QueueTask[]>();
  for (const task of queue) {
    if (task.source !== "plan" && task.status !== "completed") continue;
    const key = normalize(task.subject);
    const group = bySubject.get(key) ?? [];
    group.push(task);
    bySubject.set(key, group);
  }
  const matched = new Set<string>();
  const missing: PlannedTask[] = [];
  const ids = new Set(byId.keys());
  for (const task of planned) {
    const subject = normalize(task.subject);
    const sameUid = task.plan_line_uid && byUid.get(task.plan_line_uid);
    const sameId = byId.get(task.id);
    const sameSubject = bySubject.get(subject) ?? [];
    const existing = (sameUid && !matched.has(sameUid.id) && sameUid)
      || (sameId && !matched.has(sameId.id) && normalize(sameId.subject) === subject && sameId)
      // Repeated checklist items share a generated ID; later occurrences get a suffix on insert.
      || sameSubject.find(candidate => !matched.has(candidate.id) &&
        (sameSubject.length === 1 || candidate.id.startsWith(`${task.id}-`)));
    if (existing) {
      matched.add(existing.id);
      continue;
    }
    let id = task.id;
    if (ids.has(id)) {
      const suffix = createHash("sha256").update(`${task.phase}\0${task.subject}\0${task.description}`).digest("hex").slice(0, 8);
      id = `${task.id}-${suffix}`;
      for (let i = 2; ids.has(id); i++) id = `${task.id}-${suffix}-${i}`;
    }
    ids.add(id);
    missing.push({ ...task, id });
  }
  return { matched, missing };
}

function inspect(db: Database, plan: Awaited<ReturnType<typeof readPlan>>) {
  const saved = db.query<{ value: string }, []>(`SELECT value FROM config WHERE key = 'accepted_plan_tasks'`).get();
  const accepted: AcceptedPlan | null = saved && JSON.parse(saved.value);
  const gate = db.query<{ healthy: number }, []>(`SELECT healthy FROM infrastructure_health WHERE component = 'brain_planning_gate'`).get();
  if (!gate?.healthy || accepted?.hash !== plan.hash || !plan.tasks.length) {
    throw new HttpError(409, "This plan and its linked documents need a current Brain approval. Open the plan and use Save & check.");
  }
  const queue = readQueue(db);
  const completed = queue.filter(task => task.status === "completed");
  const { matched, missing } = compare(plan.tasks, queue);
  const rebuild = compare(plan.tasks, completed).missing;
  const justAdded = new Set(accepted.addedIds);
  const review: PlanTaskReview = {
    revision: createHash("sha256").update(JSON.stringify([plan.hash, queue])).digest("hex"),
    added: queue.filter(task => matched.has(task.id) && justAdded.has(task.id)),
    missing: missing.map(({ id, subject, status }) => ({ id, subject, status, source: "plan", active: false })),
    matching: queue.filter(task => matched.has(task.id) && !justAdded.has(task.id)),
    omitted: queue.filter(task => !matched.has(task.id) && task.status !== "completed"),
    active: queue.filter(task => task.active),
    deleteCount: queue.length - completed.length,
    preserveCount: completed.length,
    rebuildCount: rebuild.length,
  };
  return { review, missing, rebuild };
}

export async function previewPlanTasks(db: Database, workspace: WorkspaceAccess): Promise<PlanTaskReview> {
  const plan = await readPlan(workspace);
  return db.transaction(() => inspect(db, plan).review)();
}

interface ApplyRequest {
  revision: string;
  replace: boolean;
  addMissing: boolean;
  retireIds: string[];
}

export async function applyPlanTasks(db: Database, workspace: WorkspaceAccess, request: ApplyRequest):
Promise<{ createdCount: number; deletedCount: number; cancelledCount: number; preservedCompletedCount: number }> {
  const plan = await readPlan(workspace);
  return db.transaction(() => {
    const { review, rebuild, missing } = inspect(db, plan);
    if (review.revision !== request.revision) throw new HttpError(409, "The plan or task queue changed. Refresh the review before applying changes.");
    const now = new Date().toISOString();
    let deletedCount = 0;
    if (request.replace) {
      if (review.active.length) throw new HttpError(409, "Finish or release active work before replacing unfinished tasks.");
      for (const table of ["arms", "arm_state_machine"]) {
        db.run(`UPDATE ${table} SET current_task_id = NULL, current_task_subject = NULL
          WHERE current_task_id IN (SELECT id FROM tasks WHERE status != 'completed')`);
      }
      deletedCount = db.run("DELETE FROM tasks WHERE status != 'completed'").changes;
    } else {
      const eligible = new Set(review.omitted.filter(task => !task.active && task.status !== "cancelled").map(task => task.id));
      for (const id of request.retireIds) {
        if (!eligible.has(id)) throw new HttpError(409, "Only omitted, inactive tasks can be cancelled here.");
        db.run(`UPDATE tasks SET status = 'cancelled', updated_at = ?, completed_at = ?, assigned_to = NULL,
          blocked_at = NULL, blocked_reason = NULL, blocked_category = NULL, blocked_recheck_at = NULL,
          blocked_last_checked_at = NULL, blocked_review_count = 0, blocked_needs_human = 0,
          blocked_human_notified_at = NULL, blocked_review_arm_id = NULL, blocked_review_started_at = NULL WHERE id = ?`,
          [now, now, id]);
      }
    }
    const create = request.replace ? rebuild : request.addMissing ? missing : [];
    const tail = db.query<{ key: string | null; position: number }, []>(
      "SELECT MAX(order_key) AS key, COALESCE(MAX(sort_order), -1) AS position FROM tasks").get()!;
    let key = tail.key;
    for (const [i, task] of create.entries()) {
      key = generateKeyBetween(key, null);
      db.run(`INSERT INTO tasks (id, subject, description, status, priority, source_type, source_ref, phase,
        plan_line_uid, tags, metadata, sort_order, order_key, created_at, updated_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        task.id, task.subject, task.description, task.status, task.priority, task.source_type, task.source_ref,
        task.phase, task.plan_line_uid ?? null, task.tags, task.metadata, tail.position + i + 1, key, now, now,
        ["completed", "cancelled"].includes(task.status) ? now : null,
      ]);
    }
    return { createdCount: create.length, deletedCount, cancelledCount: request.retireIds.length,
      preservedCompletedCount: review.preserveCount };
  }).immediate();
}
