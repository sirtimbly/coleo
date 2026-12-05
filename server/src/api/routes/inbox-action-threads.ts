import { Hono } from "hono";
import { getColeoDir } from "../../config";
import { readActionThreads, requestActionThreadRefresh } from "../../brain/inbox-action-index";
import { snapshotCatchup } from "../../mail/inbox-catchup-store";
import { HttpError } from "../middleware/error";

export function createInboxActionThreadRoutes(options: { coleoDir?: string } = {}): Hono {
  const app = new Hono();
  const root = () => options.coleoDir ?? getColeoDir();
  app.get("/action-threads", async c => {
    requestActionThreadRefresh(root());
    return c.json(await readActionThreads(root()));
  });
  app.post("/action-threads/refresh", c => {
    requestActionThreadRefresh(root());
    return c.json({ accepted: true }, 202);
  });
  app.get("/action-threads/sources/:id", async c => {
    const id = c.req.param("id");
    if (!/^message-[a-f0-9]{64}$/.test(id)) throw HttpError.badRequest("Invalid original message ID");
    const source = (await snapshotCatchup(root(), { continuous: true })).find(source => source.id === id);
    if (!source) throw HttpError.notFound("This original message is no longer available");
    const { subject, from, body, timestamp, mailbox } = source;
    return c.json({ source: { id, subject, from, body, timestamp, mailbox } });
  });
  return app;
}
