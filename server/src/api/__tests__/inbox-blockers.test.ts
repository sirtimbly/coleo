import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { initDatabase } from "../../db";
import { readInboxBlockers } from "../inbox-blockers";
import { Maildir } from "../../mail/maildir";
import { createBrainRoutes } from "../routes/brain";
import { createTasksRoutes } from "../routes/tasks";
import { createInboxActionThreadRoutes } from "../routes/inbox-action-threads";
import { formatErrorResponse } from "../middleware/error";
import { blockerExcerpt, inboxDecisionQueue } from "../../workbench/inbox-decision-queue";
import type { InboxBlocker, InboxActionThread } from "../../workbench/inbox-action-threads";

test("immediate inbox reads, scoped decisions, review mail and replay-safe task transitions", async () => {
  const root = await mkdtemp(join(tmpdir(), "coleo-blocker-review-"));
  const db = await initDatabase(join(root, "coleo.db"));
  try {
    const app = new Hono<{ Variables: { db: typeof db; coleoDir: string } }>();
    app.use("*", async (c, next) => { c.set("db", db); c.set("coleoDir", root); await next(); });
    app.route("/inbox", createInboxActionThreadRoutes({ coleoDir: root }));
    app.route("/tasks", createTasksRoutes());
    app.route("/brain", createBrainRoutes({ coleoDir: root }));
    app.onError((error,c) => formatErrorResponse(c,error));
    const stamp = "2026-11-10T12:00:00.000Z";
    for (const id of ["blocked-a", "blocked-b", "review", "noise"]) {
      db.run(`INSERT INTO tasks(id,subject,description,status,priority,created_at,updated_at,blocked_reason,blocked_needs_human,metadata)
        VALUES(?,?,'',?,'normal',?,?, 'Choose the export',?,?)`, [id, id, id === "review" ? "completing" : "blocked",
        stamp,stamp,id.startsWith("blocked") ? 1 : 0,id === "review" ? JSON.stringify({humanReview:{status:"pending",requestedAt:stamp}}) : "{}"]);
    }
    const load = async () => (await (await app.request("/inbox/blockers")).json()).blockers as InboxBlocker[];
    const original = await load();
    expect(original.map(g => g.id).sort()).toEqual(["blocked-a","blocked-b","review"]);
    expect(inboxDecisionQueue(original, []).map(row => row.blockers.length)).toEqual([1,2]);
    const resume = (revision: string) => app.request("/tasks/blocked-a", { method: "PATCH", headers: {
      "Content-Type": "application/json", "X-Coleo-Expected-Version": revision }, body: JSON.stringify({status:"pending", assignedTo:null, blockerDecision:"Use Button."}) });
    db.run("UPDATE tasks SET dependency_blocked=1 WHERE id='blocked-a'");
    expect((await resume("stale")).status).toBe(409);
    expect((await resume(stamp)).status).toBe(200);
    expect((await resume(stamp)).status).toBe(409);
    expect((await load()).map(g => g.id).sort()).toEqual(["blocked-b","review"]);
    expect(db.query("SELECT dependency_blocked AS waiting, json_extract(metadata,'$.lastBlockerDecision.response') AS answer FROM tasks WHERE id='blocked-a'").get())
      .toEqual({waiting:1, answer:"Use Button."});
    const comments = db.query<{content:string}, []>("SELECT content FROM task_comments WHERE task_id='blocked-a'").all();
    expect(comments).toHaveLength(1);
    expect(comments[0]?.content).toContain("Use Button.");
    const respond = (version: string) => app.request("/brain/message", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({message:"APPROVE [review]",taskReview:{id:"review",version}})});
    expect((await respond("stale")).status).toBe(409);
    expect((await respond(stamp)).ok).toBe(true);
    const mail = await new Maildir(join(root,"mail/sent")).list("new");
    expect(mail).toHaveLength(1);
    expect(mail[0]?.headers).toMatchObject({"x-coleo-task-id":"review","x-coleo-review-version":stamp});
    const applyReview = () => app.request("/tasks/review", {method:"PATCH", headers:{"Content-Type":"application/json","X-Coleo-Expected-Review":stamp},
      body: JSON.stringify({metadata:{humanReview:{status:"approved",requestedAt:stamp}}})});
    expect((await applyReview()).status).toBe(200);
    expect((await applyReview()).status).toBe(409);
    const semantic: InboxActionThread = {id:"one",title:"Approve export",status:"open",kind:"decision",review:false,action:"Choose it.",
      sourceIds:[],context:"",updatedAt:stamp,relatedTaskIds:["blocked-b"]};
    expect(inboxDecisionQueue(await load(),[semantic]).find(item=>item.id==="one")?.blockers.map(b=>b.id)).toEqual(["blocked-b"]);
  } finally { db.close(); await rm(root,{recursive:true,force:true}); }
});

test("long GE-style investigation notes surface the owner request before the evidence", () => {
  const request = "The remaining unmet piece requires an OWNER decision: approve the component-producer manifest.";
  const reason = "The investigation checked the file claim and the release workflow. ".repeat(8) + request + " A human response is required.";
  expect(blockerExcerpt(reason)).toBe(request);
  expect(blockerExcerpt("Choose the registry.")).toBe("Choose the registry.");
});

test("reading the inbox and legacy Brain heartbeats never start a paid analysis", async () => {
  const root = await mkdtemp(join(tmpdir(), "coleo-inbox-passive-"));
  try {
    const app = createInboxActionThreadRoutes({ coleoDir: root });
    for (let i = 0; i < 2; i++) {
      const legacy = await app.request("/action-threads/refresh", { method: "POST" });
      expect(await legacy.json()).toEqual({ accepted: false });
      for (const path of ["/action-threads", "/action-threads/snapshot"]) {
        expect(await (await app.request(path)).json()).toMatchObject({ status: "pending", preparedAt: null });
      }
    }
    expect(await Bun.file(join(root, "inbox-action-threads/active.lock")).exists()).toBe(false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("cards show only the arm that reviewed the current request", async () => {
  const db = await initDatabase(":memory:");
  try {
    const stamp = "2026-12-10T10:00:00Z";
    const earlier = "2026-12-09T10:00:00Z";
    const later = "2026-12-11T10:00:00Z";
    db.run(`INSERT INTO tasks(id,subject,description,status,priority,created_at,updated_at,
      blocked_reason,blocked_needs_human,blocked_at,blocked_human_notified_at,blocked_category)
      VALUES('blocked','Review','', 'blocked','normal',?,?,'Choose registry',1,?,?,'bug')`, [stamp,stamp,stamp,stamp]);
    db.run(`INSERT INTO tasks(id,subject,description,status,priority,created_at,updated_at,source_type,metadata)
      VALUES('review','New finding','', 'completing','normal',?,?,'discovery',?)`,
      [stamp,stamp,JSON.stringify({ humanReview: { status: "pending", requestedAt: stamp, validationNotes: "Tests passed" } })]);
    db.run("UPDATE tasks SET blocked_at=? WHERE id='review'", [earlier]);
    function comment(task: string, author: string, created: string, content: string) {
      db.run(`INSERT INTO task_comments(id,task_id,content,author_type,author_id,client,created_at)
        VALUES(?,?,?,'arm',?,'mcp',?)`, [author,task,content,author,created]);
    }
    const reason = "Blocked-task review from Vega: still blocked.\n\nReason: Choose registry\n\nDetails";
    comment("blocked","old",earlier,reason);
    comment("blocked","other",later,reason.replace("registry","region"));
    const load = () => readInboxBlockers(db);
    comment("review","stale",earlier,"Task validated and approved by stale\n\nNotes:\nTests passed");
    expect(load().find(row => row.id === "review")).toMatchObject({ waitingSince: stamp, reviewArm: null });
    comment("review","Lyra",stamp,"Task validated and approved by Lyra\n\nNotes:\nTests passed");
    expect(load().find(row => row.id === "blocked")).toMatchObject({ reviewArm: null, resource: "bug", requestedBy: "brain" });
    expect(load().find(row => row.id === "review")).toMatchObject({ reviewArm: "Lyra", resource: "discovery" });
    comment("blocked","Vega",stamp,reason);
    expect(load().find(row => row.id === "blocked")?.reviewArm).toBe("Vega");
    db.run("UPDATE task_comments SET deleted=1 WHERE author_id='Vega'");
    expect(load().find(row => row.id === "blocked")?.reviewArm).toBeNull();
  } finally { db.close(); }
});
