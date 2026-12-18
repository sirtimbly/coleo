import { HttpError } from "./middleware/error";
import type { Database } from "bun:sqlite";

interface PausedArm {
  id: string;
  status: "idle" | "busy" | "running";
}

interface WorkspacePause {
  arms: PausedArm[];
  at: string;
}

export function workspacePause(db: Database): WorkspacePause | null {
  const row = db.query<{ value: string }, []>("SELECT value FROM config WHERE key='workspace_activity_pause'").get();
  return row ? JSON.parse(row.value) as WorkspacePause : null;
}

// These are scheduling holds. An ongoing harness call can still finish and update its arm.
// A resume must leave such changes and all pre-existing holds alone.
export function setWorkspacePause(db: Database, paused: boolean): number {
  return db.transaction(() => {
    const previous = workspacePause(db);
    const now = new Date().toISOString();
    if (paused) {
      if (previous) throw new HttpError(409, "Workspace activity is already paused");
      const arms = db.query<PausedArm, []>("SELECT id,status FROM arms WHERE status IN ('idle','busy','running')").all();
      db.run("INSERT INTO config (key,value) VALUES ('workspace_activity_pause',?)", [JSON.stringify({ arms, at: now })]);
      db.run("UPDATE arms SET status='paused',updated_at=? WHERE status IN ('idle','busy','running')", [now]);
      return arms.length;
    }
    if (!previous) throw new HttpError(409, "Workspace activity is not paused");
    let changed = 0;
    const resume = db.query("UPDATE arms SET status=?,updated_at=? WHERE id=? AND status='paused' AND updated_at=?");
    for (const arm of previous.arms) {
      if (!["idle", "busy", "running"].includes(arm.status)) throw new HttpError(409, "Invalid previous arm status");
      changed += resume.run(arm.status, now, arm.id, previous.at).changes;
    }
    db.run("DELETE FROM config WHERE key='workspace_activity_pause'");
    return changed;
  })();
}
