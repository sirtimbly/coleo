// Arm totals are lifetime counters. Keep their value at launch so a session
// reset, API restart, or viewer reconnect does not reset the launch total.
export const MIGRATION_074_ARM_LAUNCH_USAGE = `
CREATE TABLE arm_launch_usage_baselines (
  arm_id TEXT PRIMARY KEY REFERENCES arms(id) ON DELETE CASCADE,
  tokens INTEGER NOT NULL,
  cost REAL NOT NULL
);

-- For already-running arms the current session is the earliest known
-- boundary. Subtract only usage recorded before its first message.
WITH current_sessions AS (
  SELECT a.id, MIN(s.timestamp) AS first_sample
  FROM arms a JOIN arm_message_metrics s ON s.arm_id = a.id AND s.session_id = a.session_id
  GROUP BY a.id
)
INSERT INTO arm_launch_usage_baselines (arm_id, tokens, cost)
SELECT s.id, SUM(m.input_tokens + m.output_tokens + m.reasoning_tokens + m.cache_read_tokens + m.cache_write_tokens),
       SUM(m.cost)
FROM current_sessions s JOIN arm_message_metrics m ON m.arm_id = s.id AND m.timestamp < s.first_sample
GROUP BY s.id;

CREATE TRIGGER arm_usage_on_launch AFTER UPDATE OF pid, session_id ON arms
WHEN (NEW.pid IS NOT NULL AND NEW.pid IS NOT OLD.pid
      AND (OLD.pid IS NOT NULL OR OLD.session_id IS NULL OR NEW.session_id IS NOT OLD.session_id))
  OR (NEW.pid IS NULL AND OLD.pid IS NULL AND OLD.session_id IS NULL AND NEW.session_id IS NOT NULL)
BEGIN
  INSERT INTO arm_launch_usage_baselines (arm_id, tokens, cost)
  VALUES (NEW.id, COALESCE(OLD.total_tokens, 0), COALESCE(OLD.total_cost, 0))
  ON CONFLICT(arm_id) DO UPDATE SET tokens = excluded.tokens, cost = excluded.cost;
END;
`;
