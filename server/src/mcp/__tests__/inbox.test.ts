import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Hono } from "hono";
import { formatErrorResponse } from "../../api/middleware/error";
import { createBrainRoutes } from "../../api/routes/brain";
import { createMailThreadRoutes } from "../../api/routes/mail-threads";
import { createTasksRoutes } from "../../api/routes/tasks";
import { createWorkbenchInboxRoutes } from "../../api/routes/workbench-inbox";
import { InboxApi } from "../../cli/inbox/api";
import { initDatabase } from "../../db";
import { initMaildir, Maildir } from "../../mail/maildir";
import { createInboxServer } from "../inbox";

test("stdio Inbox uses the project server and sends its saved key only to that origin", async () => {
  const root = await mkdtemp(join(tmpdir(), "coleo-inbox-target-"));
  const requests: (string | null)[] = [];
  const serve = () => Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    requests.push(request.headers.get("X-API-Key"));
    return Response.json({ blockers: [] });
  } });
  const project = serve();
  const other = serve();
  const runtime = join(root, ".coleo");
  try {
    await mkdir(runtime);
    await writeFile(join(runtime, "operator.json"), JSON.stringify({
      schemaVersion: 1, values: { apiUrl: project.url.origin, apiKey: "project-key" },
    }));
    const cases: { server: string; env: Record<string, string>; expected: string | null }[] = [
      { server: project.url.origin, env: {}, expected: "project-key" },
      { server: other.url.origin, env: {}, expected: null },
      { server: other.url.origin, env: { COLEO_API_URL: project.url.origin }, expected: "project-key" },
      { server: project.url.origin, env: { COLEO_API_URL: other.url.origin }, expected: null },
      {
        server: other.url.origin,
        env: { COLEO_API_HOST: project.url.hostname, COLEO_API_PORT: project.url.port },
        expected: "project-key",
      },
      {
        server: project.url.origin,
        env: { COLEO_API_URL: project.url.origin, COLEO_API_KEY: "explicit-key" },
        expected: "explicit-key",
      },
    ];
    for (const { server, env, expected } of cases) {
      await writeFile(join(runtime, "target.json"), JSON.stringify({ schemaVersion: 1, server }));
      const client = new Client({ name: "project", version: "1" });
      try {
        await client.connect(new StdioClientTransport({
          command: process.execPath, args: [join(import.meta.dir, "../../cli/index.ts"), "mcp", "inbox"], cwd: root, env,
        }));
        expect(await call(client, "list_blockers")).toEqual({ decisions: [] });
        expect(requests.splice(0)).toEqual([expected]);
      } finally {
        await client.close();
      }
    }
  } finally {
    project.stop(true);
    other.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}, 15000);

async function withInbox(run: (client: Client, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "coleo-mcp-inbox-"));
  const db = await initDatabase(":memory:");
  const client = new Client({ name: "interactive", version: "1" });
  try {
    const app = new Hono<{ Variables: { db: typeof db; coleoDir: string } }>();
    app.use("*", async (c, next) => {
      if (c.req.header("X-API-Key") !== "test-key") return c.json({ error: "Unauthorized" }, 401);
      c.set("db", db);
      c.set("coleoDir", root);
      await next();
    });
    app.onError((error, c) => formatErrorResponse(c, error));
    app.route("/api/workbench/inbox", createWorkbenchInboxRoutes({ coleoDir: root }));
    app.route("/api/mail/threads", createMailThreadRoutes());
    app.route("/api/brain", createBrainRoutes({ coleoDir: root }));
    app.route("/api/tasks", createTasksRoutes());
    const api = new InboxApi({
      apiUrl: "https://hosted.example", headers: { "X-API-Key": "test-key", "Content-Type": "application/json" },
    }, async (url, init) => app.request(url, init));
    const [local, remote] = InMemoryTransport.createLinkedPair();
    await createInboxServer(api).connect(remote);
    await client.connect(local);
    db.run(`INSERT INTO tasks(id,subject,description,status,priority,created_at,updated_at,blocked_reason,blocked_needs_human)
      VALUES('export','Export','','blocked','normal',datetime('now'),datetime('now'),'Choose format',1)`);
    await run(client, root);
  } finally {
    await client.close();
    db.close();
    await rm(root, { recursive: true, force: true });
  }
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const response = await client.callTool({ name, arguments: args });
  const first = Array.isArray(response.content) && response.content[0];
  if (response.isError || first?.type !== "text") throw new Error(first?.text ?? "Missing tool result");
  return JSON.parse(first.text);
}

test("interactive prompt reads without marking read and replies to the original RFC message only at the reviewed revision",
  () => withInbox(async (client, root) => {
    expect((await client.getPrompt({ name: "inbox" })).messages[0]?.role).toBe("user");
    const inbox = new Maildir(join(root, "mail/inbox"));
    await initMaildir(join(root, "mail"));
    await inbox.write({ from: "brain@coleo.local", to: "human@coleo.local", date: new Date(),
      subject: "Format?", body: "CSV or JSON?", headers: { "x-coleo-thread-id": "formats", "message-id": "<q@coleo>" } });
    const page = await call(client, "list_inbox", { facet: "messages" });
    const itemId = page.items[0].id;
    const { content } = await call(client, "read_inbox_item", { itemId });
    expect(content.messages[0].body).toBe("CSV or JSON?");
    expect((await inbox.list("new"))[0]?.flags.seen).toBe(false);
    const reply = { itemId, revision: content.thread.revision, messageId: content.messages[0].id, message: "CSV" };
    await expect(call(client, "reply_inbox", { ...reply, revision: "stale" })).rejects.toThrow("Thread changed");
    expect((await call(client, "reply_inbox", reply)).status).toBe("queued");
    const sent = await new Maildir(join(root, "mail/sent")).list("new");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.headers).toMatchObject({ "in-reply-to": "<q@coleo>", "x-coleo-thread-id": "formats" });
  }));

test("human decisions reject stale or mismatched requests and resume only the selected task",
  () => withInbox(async client => {
    const { decisions } = await call(client, "list_blockers");
    expect(decisions[0].request).toBe("Choose format");
    const { blocker, task } = await call(client, "read_blocker", { taskId: decisions[0].blockers[0].id });
    expect(task.status).toBe("blocked");
    const args = { taskId: "export", version: blocker.version, decision: "resume", message: "CSV" };
    await expect(call(client, "decide_blocker", { ...args, version: "old" })).rejects.toThrow("pending request");
    await expect(call(client, "decide_blocker", { ...args, decision: "approve" })).rejects.toThrow("pending request");
    expect(await call(client, "decide_blocker", args)).toEqual({ taskId: "export", status: "pending" });
    expect((await call(client, "list_blockers")).decisions).toHaveLength(0);
  }));
