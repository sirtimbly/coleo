export const MIGRATION_075_ARM_SESSION_USAGE = `
CREATE TABLE arm_session_usage (
  arm_id TEXT NOT NULL REFERENCES arms(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  tokens INTEGER,
  cost REAL,
  PRIMARY KEY (arm_id, session_id)
);
CREATE INDEX idx_arm_message_metrics_session ON arm_message_metrics(arm_id, session_id);
CREATE TRIGGER clear_session_usage_on_first_launch AFTER INSERT ON arm_launch_usage_baselines
BEGIN
  DELETE FROM arm_session_usage WHERE arm_id = NEW.arm_id;
END;
CREATE TRIGGER clear_session_usage_on_relaunch AFTER UPDATE ON arm_launch_usage_baselines
BEGIN
  DELETE FROM arm_session_usage WHERE arm_id = NEW.arm_id;
END;
`;
