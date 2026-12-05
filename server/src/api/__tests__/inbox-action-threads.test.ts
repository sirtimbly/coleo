import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { Maildir } from "../../mail/maildir";
import { snapshotCatchup } from "../../mail/inbox-catchup-store";
import { createInboxActionThreadRoutes } from "../routes/inbox-action-threads";
import { formatErrorResponse } from "../middleware/error";

test("live source IDs survive read/archive moves and original previews never mark mail read", async () => {
  const root = await mkdtemp(join(tmpdir(), "coleo-action-sources-"));
  try {
    const inbox = new Maildir(join(root, "mail/inbox"));
    const sent = new Maildir(join(root, "mail/sent"));
    await inbox.init(); await sent.init();
    const original = await inbox.write({ from: "arm", to: "human", subject: "Approval needed", body: "Please approve.", date: new Date(), headers: {} });
    await inbox.write({ from: "brain", to: "human", subject: "Generated catch-up", body: "Derived summary", date: new Date(), headers: { "x-coleo-catchup-id": "generated" } });
    const first = await snapshotCatchup(root, { continuous: true });
    expect(first).toHaveLength(1);
    const app = new Hono();
    app.route("/inbox", createInboxActionThreadRoutes({ coleoDir: root }));
    app.onError((error, c) => formatErrorResponse(c, error));
    const response = await app.request(`/inbox/action-threads/sources/${first[0]!.id}`);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.source.body).toBe("Please approve.");
    expect(data.source.path).toBeUndefined();
    expect((await inbox.list("new"))).toHaveLength(2);
    await inbox.markSeen(original.id, { strict: true });
    const read = await snapshotCatchup(root, { continuous: true });
    expect(read[0]).toMatchObject({ id: first[0]!.id, unread: false });
    await inbox.archive(original.id, { strict: true });
    const archived = await snapshotCatchup(root, { continuous: true });
    expect(archived[0]).toMatchObject({ id: first[0]!.id, unread: false, mailbox: "archive" });
    expect((await app.request(`/inbox/action-threads/sources/${first[0]!.id}`)).status).toBe(200);
    expect((await app.request('/inbox/action-threads/sources/not-a-message')).status).toBe(400);
    expect((await app.request(`/inbox/action-threads/sources/message-${"0".repeat(64)}`)).status).toBe(404);
  } finally { await rm(root, { recursive: true, force: true }); }
});
