// Status writes supersede the workspace hold, even if the arm is paused again.
// Heartbeats, activity and log writes leave the hold intact.
export const MIGRATION_080_WORKSPACE_PAUSE = `
CREATE TABLE workspace_paused_arms (
  arm_id TEXT PRIMARY KEY REFERENCES arms(id) ON DELETE CASCADE,
  previous_status TEXT NOT NULL CHECK (previous_status IN ('idle','busy','running'))
);

CREATE TRIGGER clear_workspace_pause AFTER UPDATE OF status ON arms
WHEN OLD.status = 'paused'
BEGIN
  DELETE FROM workspace_paused_arms WHERE arm_id = OLD.id;
END;
`;
