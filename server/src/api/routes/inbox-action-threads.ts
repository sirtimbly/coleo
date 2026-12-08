import type { Database } from "bun:sqlite";
import { readInboxBlockers } from "../inbox-blockers";
import { Hono } from "hono";
import { getColeoDir } from "../../config";
import { readActionThreads, requestActionThreadRefresh } from "../../brain/inbox-action-index";
import { snapshotCatchup } from "../../mail/inbox-catchup-store";
import { HttpError } from "../middleware/error";

export function createInboxActionThreadRoutes(options: { coleoDir?: string } = {}) {
  const app = new Hono<{ Variables: { db: Database } }>();
  app.get("/blockers", c => c.json({ blockers: readInboxBlockers(c.var.db) }));
  const root = () => options.coleoDir ?? getColeoDir();
  // Old clients poll the collection. New clients use /snapshot so they cannot trigger work on an older API.
  app.get("/action-threads", async c => c.json(await readActionThreads(root())));
  app.get("/action-threads/snapshot", async c => c.json(await readActionThreads(root())));
  // Older Brains POST here on every tick.
  app.post("/action-threads/refresh", c => c.json({ accepted: false }));
  app.post("/action-threads/analyze", c => {
    requestActionThreadRefresh(root());
    return c.json({ accepted: true }, 202);
  });
  app.get("/action-threads/sources/:id", async c => {
    const id = c.req.param("id");
    if (!/^message-[a-f0-9]{64}$/.test(id)) throw HttpError.badRequest("Invalid original message ID");
    const source = (await snapshotCatchup(root(), { continuous: true })).find(source => source.id === id);
    if (!source) throw HttpError.notFound("This original message is no longer available");
    const { subject, from, body, timestamp, mailbox } = source;
    return c.json({ source: { id, subject, from, body, timestamp, mailbox, messageId: source.headers?.["message-id"] ?? source.messageId,
      threadId: source.headers?.["x-coleo-thread-id"] ?? source.headers?.["x-coleo-task-id"] ?? source.headers?.["x-coleo-bug-id"] ?? source.headers?.["x-coleo-request-id"] } });
  });
  return app;
}
