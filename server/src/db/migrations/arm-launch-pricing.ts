// A launch owns its billing context even after its runtime fields are cleared.
const saveLaunch = `INSERT OR REPLACE INTO arm_launch_pricing (arm_id, agent_id, host, harness, provider, model)
  VALUES (NEW.id, NEW.agent_id, NEW.host, NEW.harness, NEW.provider, NEW.model);`;

export const MIGRATION_077_ARM_LAUNCH_PRICING = `
CREATE TABLE arm_launch_pricing (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  arm_id TEXT NOT NULL UNIQUE REFERENCES arms(id) ON DELETE CASCADE,
  agent_id TEXT, host TEXT, harness TEXT, provider TEXT, model TEXT,
  subscription INTEGER NOT NULL DEFAULT 0
);
INSERT INTO arm_launch_pricing (arm_id, agent_id, host, harness, provider, model)
SELECT id, agent_id, host, harness, provider, model FROM arms
WHERE pid IS NOT NULL OR session_id IS NOT NULL OR agent_id IS NOT NULL;
CREATE TRIGGER arm_pricing_insert AFTER INSERT ON arms
WHEN NEW.pid IS NOT NULL OR NEW.session_id IS NOT NULL OR NEW.agent_id IS NOT NULL
BEGIN ${saveLaunch} END;
CREATE TRIGGER arm_pricing_launch AFTER UPDATE OF pid, session_id, agent_id, host, harness, provider, model ON arms
WHEN (NEW.pid IS NOT NULL OR NEW.session_id IS NOT NULL OR NEW.agent_id IS NOT NULL)
  AND ((NEW.pid IS NOT NULL AND NEW.pid IS NOT OLD.pid)
    OR (OLD.pid IS NULL AND OLD.session_id IS NULL AND NEW.session_id IS NOT NULL)
    OR NEW.agent_id IS NOT OLD.agent_id OR NEW.host IS NOT OLD.host
    OR NEW.harness IS NOT OLD.harness OR NEW.provider IS NOT OLD.provider OR NEW.model IS NOT OLD.model)
BEGIN ${saveLaunch} END;
`;
