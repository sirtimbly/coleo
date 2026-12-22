import type { Database } from "bun:sqlite";
import type { InboxBlocker } from "../workbench/inbox-action-threads";

/** Current gates are available even before the first mailbox analysis completes. */
export function readInboxBlockers(db: Database): InboxBlocker[] {
  const gate = db.query<{ error: string | null; last_check: string }, []>(
    "SELECT error,last_check FROM infrastructure_health WHERE component='brain_planning_gate' AND healthy=0"
  ).get();
  // A worker, assignee or previous reviewer need not have written the current request.
  // Match the Brain's review comment to this gate's actual notes and time window.
  const tasks = db.query<InboxBlocker, []>(`
    WITH candidates AS (
      SELECT t.*, CASE WHEN json_type(CASE WHEN json_valid(t.metadata) THEN t.metadata END,'$.humanReview')='object'
        THEN json_extract(t.metadata,'$.humanReview') END AS review
      FROM tasks t WHERE t.status IN ('blocked','completing')
    )
    SELECT t.id, t.subject, t.priority, t.mail_thread_id AS mailThreadId, t.updated_at AS version,
      CASE WHEN t.blocked_category='bug' OR EXISTS (SELECT 1 FROM bugs b WHERE b.id=t.source_ref) THEN 'bug'
           WHEN t.source_type='discovery' THEN 'discovery'
           WHEN t.source_type='plan' THEN 'plan'
           ELSE 'task' END AS resource,
      CASE WHEN t.status='completing' OR t.blocked_category='planning'
           OR t.blocked_human_notified_at >= t.blocked_at THEN 'brain' END AS requestedBy,
      (SELECT COALESCE(NULLIF(c.author_name,''),c.author_id) FROM task_comments c
       WHERE c.task_id=t.id AND c.deleted=0 AND c.author_type='arm'
         AND CASE WHEN t.status='completing' THEN
           c.created_at >= json_extract(review,'$.requestedAt')
           AND c.content LIKE 'Task validated and approved by %'
           AND substr(c.content, instr(c.content, char(10)||'Notes:'||char(10))) =
             char(10)||'Notes:'||char(10)||json_extract(review,'$.validationNotes')
         ELSE
           c.created_at >= t.blocked_at AND c.content LIKE 'Blocked-task review from %'
           AND instr(c.content, char(10)||'Reason: '||t.blocked_reason||char(10)) > 0
         END
       ORDER BY c.created_at DESC, c.id DESC LIMIT 1) AS reviewArm,
      CASE WHEN t.status='completing' THEN 'approval' ELSE 'blocked' END AS kind,
      CASE WHEN t.status='completing' THEN COALESCE(json_extract(review,'$.validationNotes'),'Review the completed work.')
           ELSE COALESCE(t.blocked_reason,'Review the blocker on this task.') END AS reason,
      COALESCE(CASE WHEN t.status='completing' THEN json_extract(review,'$.requestedAt')
                    ELSE t.blocked_at END, t.updated_at) AS waitingSince,
      (SELECT COUNT(DISTINCT d.task_id) FROM task_dependencies d JOIN tasks child ON child.id=d.task_id
        WHERE d.depends_on_task_id=t.id AND child.status NOT IN ('completed','cancelled','failed')) AS dependents
    FROM candidates t WHERE (t.status='blocked' AND t.blocked_needs_human=1)
       OR (t.status='completing' AND json_extract(review,'$.status')='pending')
    ORDER BY CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
      dependents DESC, waitingSince ASC, t.id ASC
  `).all();
  return gate ? [{ id: "brain:planning-gate", subject: "Restore project planning", reason: gate.error || "Project planning is blocked.",
    kind: "planning", requestedBy: "brain", resource: "plan", priority: "critical", waitingSince: gate.last_check, version: gate.last_check, dependents: 0 }, ...tasks] : tasks;
}
