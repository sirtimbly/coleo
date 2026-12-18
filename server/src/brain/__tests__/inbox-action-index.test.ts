import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareActionIndex, readActionThreads } from "../inbox-action-index";
import { actionFingerprint } from "../inbox-action-cache";
import type { ActionIndexDependencies } from "../inbox-action-index";
import type { CatchupSnapshot } from "../../mail/inbox-catchup-store";
import type { CatchupFacts } from "../inbox-catchup-facts";

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "coleo-action-index-")); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });
const source = (id: string, body = "Please approve the public name", minute = 0): CatchupSnapshot => ({
  id, messageId: id, hash: actionFingerprint(body), path: `/unused/${id}`, body, subject: "Public name approval", from: "human",
  timestamp: `2026-11-12T10:${String(minute).padStart(2, "0")}:00.000Z`, unread: true, mailbox: "inbox",
});
const proposal = { title: "Approve the public name", kind: "decision", taskIds: [], bugIds: [], armIds: [], files: [],
  includes: "Public name approval", excludes: "Technical repairs", resolves: "Explicit human approval of the name", reopens: "Explicitly revoked approval" };
function fixture(sources: CatchupSnapshot[]) {
  const discovered: string[][] = [];
  const judged: Array<{ id: string; question: string }> = [];
  let calls = 0;
  const facts: CatchupFacts = { capturedAt: "2026-11-12T10:00:00Z", tasks: [], bugs: [], arms: [], activeClaims: [],
    decisionRecords: [], policy: "test", messages: Object.fromEntries(sources.map(source => [source.id,
      { taskIds: [], bugIds: [], armIds: [], claimReports: [], disposition: "evaluate", reason: "Approval pending" }])) };
  const input: ActionIndexDependencies = { sources, facts, generation: "test-v1",
    brain: async (task, input) => {
      calls++;
      if (task.startsWith("Propose")) {
        discovered.push((input as { overview: Array<{ id: string }> }).overview.map(row => row.id));
        return { threads: [proposal] };
      }
      if (task.startsWith("Reconcile")) return { matches: [] };
      return { context: "A public name needs human approval.", action: "Confirm the name." };
    },
    query: async request => {
      const message = request.state.message as { id: string; body: string };
      const effect = message.body.includes("Approved") ? "resolved" : message.body.includes("revoked") ? "reopened" : "open";
      return { model: "test", usage: { input_tokens: 1, output_tokens: 1 }, answers: Object.fromEntries(
        Object.entries(request.questions).map(([id, question]) => {
          judged.push({ id: message.id, question: id });
          return [id, question.type === "noul" ? { type: "noul", noul: id === "operator_needed" ? 1 : 0 }
            : { type: "choice", choice: effect, confidence: 1, probabilities: Object.fromEntries(
              ["open", "resolved", "reopened", "informational", "uncertain", "unrelated"].map(value => [value, value === effect ? 1 : 0])) }];
        })) };
    },
  };
  return { input, discovered, judged, calls: () => calls };
}

test("persists thread identity, skips unchanged model work and incrementally closes/reopens threads", async () => {
  const first = fixture([source("a")]);
  const initial = await prepareActionIndex(root, first.input);
  expect(initial.threads).toHaveLength(1);
  const id = initial.threads[0]!.id;
  expect(initial.threads[0]!.status).toBe("open");
  const same = fixture([source("a")]);
  same.input.facts.capturedAt = "2026-11-12T10:01:00Z";
  expect((await prepareActionIndex(root, same.input)).revision).toBe(initial.revision);
  expect(same.calls()).toBe(0);
  expect(same.judged).toEqual([]);
  const reply = fixture([source("a"), source("b", "Approved: the public name", 2)]);
  const resolved = await prepareActionIndex(root, reply.input);
  expect(reply.discovered).toEqual([["b"]]);
  expect(reply.judged.every(item => item.id === "b")).toBe(true);
  expect(resolved.threads).toHaveLength(1);
  expect(resolved.threads[0]).toMatchObject({ id, status: "resolved", sourceIds: ["a", "b"] });
  const reopen = fixture([...reply.input.sources, source("c", "Approval revoked; choose another name", 3)]);
  const reopened = await prepareActionIndex(root, reopen.input);
  expect(reopened.threads[0]).toMatchObject({ id, status: "open" });
  expect(reopen.discovered).toEqual([["c"]]);
  expect(reopen.judged.every(item => item.id === "c")).toBe(true);
  expect((await readActionThreads(root)).threads[0]!.id).toBe(id);
});

test("rechecks affected facts and model revisions, preserving the last valid snapshot on failure", async () => {
  const first = fixture([source("a"), source("b", "Unrelated update", 1)]);
  await prepareActionIndex(root, first.input);
  const changed = fixture(first.input.sources);
  changed.input.facts.messages.a!.reason = "A relevant requirement changed";
  await prepareActionIndex(root, changed.input);
  expect(changed.discovered).toEqual([["a"]]);
  expect(changed.judged.every(item => item.id === "a")).toBe(true);
  const persisted = await readFile(join(root, "inbox-action-threads/index.json"), "utf8");
  const failed = fixture([source("a"), source("c", "New request", 2)]);
  failed.input.query = async () => { throw new Error("Provider unavailable"); };
  await expect(prepareActionIndex(root, failed.input)).rejects.toThrow("Provider unavailable");
  expect(await readFile(join(root, "inbox-action-threads/index.json"), "utf8")).toBe(persisted);
  const modelChange = fixture(first.input.sources);
  modelChange.input.generation = "test-v2";
  await prepareActionIndex(root, modelChange.input);
  expect(modelChange.discovered).toEqual([["a", "b"]]);
});

test("a differently worded proposal joins the persistent thread without invalidating historical judgments", async () => {
  const first = fixture([source("a")]);
  const initial = await prepareActionIndex(root, first.input);
  const reply = fixture([source("a"), source("b", "Approved: the public name", 2)]);
  reply.input.brain = async (task, input) => {
    if (task.startsWith("Propose")) return { threads: [{ ...proposal, title: "Confirm the package identifier" }] };
    if (task.startsWith("Reconcile")) {
      const value = input as { left: Array<{ id: string }>; right: Array<{ id: string }> };
      return { matches: [{ leftId: value.left[0]!.id, rightId: value.right.at(-1)!.id }] };
    }
    throw new Error("A resolved thread does not need another summary");
  };
  const resolved = await prepareActionIndex(root, reply.input);
  expect(resolved.threads).toHaveLength(1);
  expect(resolved.threads[0]).toMatchObject({ id: initial.threads[0]!.id, status: "resolved" });
  expect(reply.judged.every(item => item.id === "b")).toBe(true);
});

test("reading and archiving originals does not erase thread identity or leave deleted evidence", async () => {
  const first = fixture([source("a")]);
  const initial = await prepareActionIndex(root, first.input);
  const read = fixture([{ ...source("a"), unread: false }]);
  expect((await prepareActionIndex(root, read.input)).threads[0]!.id).toBe(initial.threads[0]!.id);
  const archived = fixture([{ ...source("a"), unread: false, mailbox: "archive" }]);
  const view = await prepareActionIndex(root, archived.input);
  expect(view.threads[0]!.id).toBe(initial.threads[0]!.id);
  expect(view.sources[0]!.mailbox).toBe("archive");
  const removed = fixture([]);
  expect((await prepareActionIndex(root, removed.input)).threads).toEqual([]);
});

test("one open decision keeps both directly linked blockers and replies to the latest request", async () => {
  const requests = ["one", "two"].map((id, i) => ({
    ...source(id, "Please approve the public name", i),
    headers: { "x-coleo-type": "task-blocked-human", "x-coleo-task-id": id },
  }));
  const initial = fixture([requests[0]!]);
  const first = await prepareActionIndex(root, initial.input);
  const next = fixture(requests);
  const refreshed = await prepareActionIndex(root, next.input);
  expect(refreshed.threads).toHaveLength(1);
  expect(refreshed.threads[0]).toMatchObject({ id: first.threads[0]!.id, relatedTaskIds: ["one", "two"], replySourceId: "two" });
});

test("infrastructure notices stay in runtime reports and bypass model evaluation", async () => {
  const run = fixture([{ ...source("health"), subject: "[coleo] Infrastructure health issues detected" }]);
  const view = await prepareActionIndex(root, run.input);
  expect(view.threads).toHaveLength(1);
  expect(view.threads[0]).toMatchObject({ kind: "coleo_runtime", sourceIds: ["health"] });
  expect(view.needsReview).toEqual([]);
  expect(run.calls()).toBe(0);
  expect(run.judged).toHaveLength(0);
});

test("mail cards keep the reporting arm and message type separate from the sender", async () => {
  const message = { ...source("a"), from: "brain@coleo.local",
    headers: { "x-coleo-from": "Vega", "x-coleo-type": "discovery", "x-unrelated": "private" } };
  const view = await prepareActionIndex(root, fixture([message]).input);
  expect(view.sources[0]).toMatchObject({ from: "brain@coleo.local", reportedBy: "Vega", messageType: "discovery" });
  expect(view.sources[0]).not.toHaveProperty("headers");
});
