export const MIGRATION_077_ARM_MESSAGE_RUN = `
ALTER TABLE arm_message_metrics ADD COLUMN run_id TEXT;

-- Preserve the arm's explicit focus when it has multiple outstanding claims.
-- Replayed messages keep their original attribution on upsert.
CREATE TRIGGER attribute_arm_message_run AFTER INSERT ON arm_message_metrics
BEGIN
  UPDATE arm_message_metrics SET run_id = (
    SELECT r.id FROM arm_runs r JOIN arms a ON a.id = r.arm_id
    WHERE r.arm_id = NEW.arm_id AND r.ended_at IS NULL
      AND julianday(r.started_at) <= julianday(NEW.timestamp)
      AND ((r.work_kind = 'task' AND r.work_id = a.current_task_id AND a.current_bug_id IS NULL)
        OR (r.work_kind = 'bug' AND r.work_id = a.current_bug_id AND a.current_task_id IS NULL))
  ) WHERE id = NEW.id;
END;
`;
