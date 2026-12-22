import { HttpError } from "./middleware/error";
import type { Database } from "bun:sqlite";

export function isWorkspacePaused(db: Database): boolean {
  return Boolean(db.query("SELECT 1 FROM config WHERE key='workspace_activity_pause'").get());
}

// A scheduling hold does not cancel an ongoing harness call. If it changes status,
// the database clears the hold and the new status wins on resume.
export function setWorkspacePause(db: Database, paused: boolean): number {
  return db.transaction(() => {
    if (isWorkspacePaused(db) === paused) {
      throw new HttpError(409, paused ? "Workspace activity is already paused" : "Workspace activity is not paused");
    }
    const now = new Date().toISOString();
    if (paused) {
      db.run("INSERT INTO config (key,value) VALUES ('workspace_activity_pause',?)", [now]);
      db.run(`INSERT INTO workspace_paused_arms (arm_id, previous_status)
        SELECT id, status FROM arms WHERE status IN ('idle','busy','running')`);
      return db.run(`UPDATE arms SET status='paused', updated_at=?
        WHERE id IN (SELECT arm_id FROM workspace_paused_arms)`, [now]).changes;
    }
    db.run("DELETE FROM config WHERE key='workspace_activity_pause'");
    // Count only resumed arms, excluding the trigger's deletion of each hold.
    return db.query(`UPDATE arms SET status=hold.previous_status, updated_at=?
      FROM workspace_paused_arms AS hold WHERE arms.id=hold.arm_id AND arms.status='paused'
      RETURNING id`).all(now).length;
  })();
}
