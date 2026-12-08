import type { Database } from "bun:sqlite";
import type { InboxBlocker } from "../workbench/inbox-action-threads";

/** Current gates are available even before the first mailbox analysis completes. */
export function readInboxBlockers(db: Database): InboxBlocker[] {
  const gate = db.query<{ error: string | null; last_check: string }, []>(
    "SELECT error,last_check FROM infrastructure_health WHERE component='brain_planning_gate' AND healthy=0"
  ).get();
  const tasks = db.query<InboxBlocker, []>(`
    WITH candidates AS (
      SELECT t.*, CASE WHEN json_type(CASE WHEN json_valid(t.metadata) THEN t.metadata END,'$.humanReview')='object'
        THEN json_extract(t.metadata,'$.humanReview') END AS review
      FROM tasks t WHERE t.status IN ('blocked','completing')
    )
    SELECT t.id, t.subject, t.priority, t.mail_thread_id AS mailThreadId, t.updated_at AS version,
      CASE WHEN t.status='completing' THEN 'approval' ELSE 'blocked' END AS kind,
      CASE WHEN t.status='completing' THEN COALESCE(json_extract(review,'$.validationNotes'),'Review the completed work.')
           ELSE COALESCE(t.blocked_reason,'Review the blocker on this task.') END AS reason,
      COALESCE(t.blocked_at,json_extract(review,'$.requestedAt'),t.updated_at) AS waitingSince,
      (SELECT COUNT(DISTINCT d.task_id) FROM task_dependencies d JOIN tasks child ON child.id=d.task_id
        WHERE d.depends_on_task_id=t.id AND child.status NOT IN ('completed','cancelled','failed')) AS dependents
    FROM candidates t WHERE (t.status='blocked' AND t.blocked_needs_human=1)
       OR (t.status='completing' AND json_extract(review,'$.status')='pending')
    ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
      dependents DESC, waitingSince ASC, t.id ASC
  `).all();
  return gate ? [{ id: "brain:planning-gate", subject: "Restore project planning", reason: gate.error || "Project planning is blocked.",
    kind: "planning", priority: "critical", waitingSince: gate.last_check, version: gate.last_check, dependents: 0 }, ...tasks] : tasks;
}
