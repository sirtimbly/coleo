import { expect, test } from "bun:test";
import { catchupOverview, planCatalogueCatchup, reduceCatalogueThread } from "../inbox-catchup-catalogue";
import { CATCHUP_DEFAULTS } from "../inbox-catchup-batching";
import { reconcileCatchupThreads } from "../inbox-catchup-reconcile";
import type { CatalogueDecision } from "../inbox-catchup-catalogue";
import type { CatchupSource } from "../../workbench/inbox-catchup";
import type { JevCatchupRequest } from "../inbox-catchup-questions";
import type { CatchupFacts } from "../inbox-catchup-facts";

const thread = { title: "Release task 42 file claim", kind: "stale_claim", taskIds: ["task-42"], bugIds: [], armIds: [], files: ["src/app.ts"],
  includes: "Task 42 on src/app.ts only", excludes: "Other tasks and files",
  resolves: "Explicit release of task 42 src/app.ts claim", reopens: "Claim reacquired and task 42 blocked again" };
const source = (id: string, minute = 1, unread = true): CatchupSource => ({ id, body: "Please release task 42 src/app.ts claim.",
  subject: "Blocked", from: "arm", timestamp: `2026-11-07T10:${String(minute).padStart(2, "0")}:00.000Z`, unread, mailbox: "inbox" });
function response(request: JevCatchupRequest, effect = "open", uncovered = 0, probability = .99) {
  return { model: "jev-test", usage: { input_tokens: 100, output_tokens: 10 },
    answers: Object.fromEntries(Object.keys(request.questions).map(id => [id, id === "uncovered" || id === "operator_needed" ? { type: "noul", noul: uncovered }
      : { type: "choice", choice: effect, confidence: .9, probabilities: Object.fromEntries(
        ["unrelated", "open", "resolved", "reopened", "informational", "uncertain"].map(key => [key, key === effect ? probability : (1 - probability) / 5])) }])) };
}
function decision(sourceId: string, effect: CatalogueDecision["effect"]): CatalogueDecision {
  return { sourceId, threadId: "thread-0", effect, selected: effect, probability: .99, probabilities: {} };
}

test("overview preserves every character rather than truncating large mailboxes", () => {
  const sources = Array.from({ length: 52 }, (_, index) => ({ ...source(`source-${index}`), body: "long message ".repeat(1000) }));
  const overview = catchupOverview(sources);
  for (const source of sources) expect(overview.filter(row => row.id === source.id).map(row => row.excerpt).join("")).toBe(source.body);
  expect(overview.every(row => !row.truncated)).toBe(true);
});

test("raising discovery context and part limits reduces batches without dropping evidence", async () => {
  const sources = Array.from({ length: 80 }, (_, index) => ({ ...source(`batch-${index}`), body: "x".repeat(4000) }));
  const run = async (inputBytes: number, batchMessages: number) => {
    const seen: string[] = [];
    const result = await planCatalogueCatchup(sources, async (_task, input) => {
      seen.push(...(input as { overview: Array<{ id: string }> }).overview.map(row => row.id));
      return { threads: [] };
    }, { inputBytes, batchMessages, query: async request => response(request, "unrelated", .99) });
    expect(seen.sort()).toEqual(sources.map(source => source.id).sort());
    expect(result.plan.archiveSourceIds).toEqual([]);
    return result.metrics.discoveryBatches;
  };
  expect(await run(100000, 64)).toBeGreaterThan(2);
  expect(await run(1000000, 64)).toBe(2);
  expect(await run(1000000, 512)).toBe(1);
});

test("overview runs once; JEV sees full message; full originals reach final LLM", async () => {
  const calls: Array<{ task: string; input: unknown }> = [];
  const full = { ...source("a"), body: "Important original evidence. ".repeat(100) };
  const result = await planCatalogueCatchup([full], async (task, input) => {
    calls.push({ task, input });
    return calls.length === 1 ? { threads: [thread] } : { context: "Task 42 remains blocked.", action: "Release task 42's file claim." };
  }, { query: async request => {
    expect((request.state.message as { body: string }).body).toBe(full.body);
    return response(request);
  } });
  expect(calls).toHaveLength(2);
  expect((calls[1]!.input as { messages: Array<{ body: string }> }).messages[0]!.body).toBe(full.body);
  expect(result.plan.actions[0]!.sourceIds).toEqual(["a"]);
});

test("one full message can close multiple proposed threads without final synthesis", async () => {
  const result = await planCatalogueCatchup([source("a")], async task => task.startsWith("Reconcile") ? { matches: [] } : ({ threads: [thread, { ...thread, title: "Second distinct request" }] }),
    { query: async request => response(request, "resolved") });
  expect(result.plan.resolvedTopics).toBe(2);
  expect(result.metrics.brainCalls).toBe(2);
  expect(result.plan.actions).toHaveLength(0);
});

test("unmatched messages stay available for review", async () => {
  const result = await planCatalogueCatchup([source("a")], async () => ({ threads: [thread] }),
    { query: async request => response(request, "unrelated", .99) });
  expect(result.plan.retainedSources?.map(source => source.sourceId)).toEqual(["a"]);
  expect(result.plan.archiveSourceIds).toEqual([]);
  expect(result.metrics.unmatchedUnread).toBe(1);
  expect(result.metrics.uncoveredUnread).toBe(1);
});

test("unsupported claim proposals do not abort independent approvals or archive uncovered originals", async () => {
  for (const ownerStatus of [null, "idle", "stopped", "deleted"]) {
    const facts: CatchupFacts = { capturedAt: source("a").timestamp, tasks: [], bugs: [], arms: [], policy: "test", decisionRecords: [],
      activeClaims: ownerStatus ? [{ arm_id: "owner", file_path: "src/app.ts", claim_type: "write",
        claimed_at: source("a").timestamp, ownerStatus }] : [],
      messages: { a: { taskIds: ["task-42"], bugIds: [], armIds: [], disposition: "evaluate", reason: "Independent approval pending",
        claimReports: [{ file: "src/app.ts", reportedOwner: "owner", ownerStatus: ownerStatus ?? "deleted",
          currentClaims: [], needsOperator: ownerStatus === "stopped" || ownerStatus === "deleted" }] } } };
    const approval = { ...thread, kind: "decision", title: "Approve public name", files: [],
      includes: "Public name approval", resolves: "Human approves name" };
    const result = await planCatalogueCatchup([source("a")], async task => task.startsWith("Propose")
      ? { threads: [thread, approval] } : { context: "Human intervention pending", action: "Review the request" },
    { facts, query: async request => response(request, "open", .99) });
    expect(result.plan.actions).toHaveLength(ownerStatus === "stopped" || ownerStatus === "deleted" ? 2 : 1);
    expect(result.plan.archiveSourceIds).toEqual([]);
    expect(result.plan.retainedSources?.map(source => source.sourceId)).toEqual(["a"]);
  }
});

test("uncovered issue keeps a multi-topic original while its known action is summarized", async () => {
  let calls = 0;
  const result = await planCatalogueCatchup([source("a")], async () => ++calls === 1 ? { threads: [thread] }
    : { context: "Blocked", action: "Release claim" }, { query: async request => response(request, "open", .99) });
  expect(result.plan.actions).toHaveLength(1);
  expect(result.plan.retainedSources?.map(source => source.sourceId)).toEqual(["a"]);
  expect(result.metrics.unmatchedUnread).toBe(0);
});

test("low-probability closure is kept open", async () => {
  let calls = 0;
  const result = await planCatalogueCatchup([source("a")], async () => ++calls === 1 ? { threads: [thread] }
    : { context: "Needs review", action: "Check the claim" }, { query: async request => response(request, "resolved", 0, .75) });
  expect(result.plan.resolvedTopics).toBe(0);
  expect(result.decisions[0]!.effect).toBe("uncertain");
});

test("malformed or omitted JEV answers fail safely", async () => {
  await expect(planCatalogueCatchup([source("a")], async () => ({ threads: [thread] }), { query: async request => {
    const answer = response(request);
    delete answer.answers.uncovered;
    return answer;
  } })).rejects.toThrow("omitted or added");
});

test("chronology is independent of completion order and progress does not clear blockers", () => {
  const sources = [source("a", 1), source("b", 2), source("c", 3)];
  expect(reduceCatalogueThread([decision("b", "resolved"), decision("a", "open"), decision("c", "informational")], sources).status).toBe("resolved");
  expect(reduceCatalogueThread([decision("a", "open"), decision("b", "informational")], sources).status).toBe("open");
  expect(reduceCatalogueThread([decision("a", "resolved"), decision("c", "reopened")], sources).status).toBe("open");
});

test("equal-timestamp conflicts and possible repeated requests remain reviewable", () => {
  expect(reduceCatalogueThread([decision("a", "resolved"), decision("b", "open")], [source("a"), source("b")])).toMatchObject({ status: "open", review: true });
  expect(reduceCatalogueThread([decision("a", "resolved"), decision("b", "open")], [source("a", 1), source("b", 2)])).toMatchObject({ status: "open", review: true });
});

test("per-message concurrency stays bounded", async () => {
  let active = 0; let maximum = 0; let brainCalls = 0;
  await planCatalogueCatchup(Array.from({ length: 6 }, (_, index) => source(`s-${index}`)), async () => ++brainCalls === 1 ? { threads: [thread] }
    : { context: "Blocked", action: "Release claim" }, { concurrency: 2, query: async request => {
      active++; maximum = Math.max(maximum, active);
      await new Promise(resolve => setTimeout(resolve, 2)); active--;
      return response(request);
    } });
  expect(maximum).toBe(2);
});

test("long messages reach JEV in full through numbered parts and remain unarchived", async () => {
  const body = "中🙂\n".repeat(10_000);
  const seen: string[] = [];
  const result = await planCatalogueCatchup([{ ...source("a"), body }], async task => task.startsWith("Propose")
    ? { threads: [] } : { matches: [] }, { query: async request => {
      seen.push((request.state.message as { body: string }).body);
      return response(request, "unrelated");
    } });
  expect(seen.join("")).toBe(body);
  expect(result.plan.archiveSourceIds).toEqual([]);
  expect(result.plan.retainedSources).toHaveLength(1);
});

test("oversized synthesis packets batch all originals into evidence notes", async () => {
  let calls = 0;
  const sources = Array.from({ length: 8 }, (_, index) => ({ ...source(`a-${index}`), body: "z".repeat(15_000) }));
  const result = await planCatalogueCatchup(sources, async (task, input) => {
    calls++;
    expect(Buffer.byteLength(JSON.stringify(input))).toBeLessThanOrEqual(100_000);
    if (task.startsWith("Propose")) return { threads: [thread] };
    if (task.startsWith("Reconcile")) return { matches: [{ leftId: "thread-0", rightId: "thread-1" }] };
    if (task.startsWith("Extract evidence")) return { evidence: "The claim remains blocked." };
    return { context: "Blocked", action: "Release the claim" };
  }, { query: async request => response(request) });
  expect(calls).toBeGreaterThan(3);
  expect(result.plan.actions[0]!.sourceIds).toHaveLength(8);
  expect(result.plan.actions[0]!.action).toBe("Release the claim");
});

test("a bad action draft retries only that action and retains its originals if the retry fails", async () => {
  for (const repaired of [false, true]) {
    let attempts = 0;
    let healthyDrafts = 0;
    const sources = [source("a"), source("b")];
    const result = await planCatalogueCatchup(sources, async (task, input) => {
      if (task.startsWith("Reconcile")) return { matches: [] };
      if (task.startsWith("Propose")) return { threads: [thread, { ...thread, title: "Other claim" }] };
      if ((input as { thread: { id: string } }).thread.id === "thread-0") {
        attempts++;
        if (attempts === 2) expect(task).toContain("context (too_big)");
        if (attempts === 1 || !repaired) return { action: "Release claim", context: "x".repeat(801) };
      } else healthyDrafts++;
      return { action: "Release claim", context: "Claim still held." };
    }, { query: async request => {
      const answer = response(request);
      const otherId = (request.state.message as { id: string }).id === "a" ? "thread-1" : "thread-0";
      answer.answers[otherId] = response(request, "unrelated").answers[otherId]!;
      return answer;
    } });
    expect(attempts).toBe(2);
    expect(healthyDrafts).toBe(1);
    expect(result.plan.actions).toHaveLength(2);
    expect(result.plan.actions[0]!.sourceIds).toEqual(["a"]);
    expect(result.plan.archiveSourceIds).toEqual(repaired ? ["a", "b"] : ["b"]);
    expect(result.plan.retainedSources?.map(source => source.sourceId)).toEqual(repaired ? [] : ["a"]);
    if (!repaired) {
      expect(result.plan.actions[0]!.context).toContain("context (too_big)");
      expect(result.threadViews.find(view => view.id === "thread-0")?.review).toBe(true);
    }
  }
});

test("large action drafts share evidence slots, report progress, and keep malformed notes out of synthesis", async () => {
  for (const invalid of [false, true]) {
    let active = 0;
    let peak = 0;
    let finals = 0;
    const progress: string[] = [];
    const sources = Array.from({ length: 24 }, (_, index) => ({ ...source(`a-${index}`), body: "z".repeat(11000) }));
    const result = await planCatalogueCatchup(sources, async (task, input) => {
      if (task.startsWith("Reconcile")) return { matches: [] };
      if (task.startsWith("Propose")) return { threads: [thread, { ...thread, title: "Other claim" }] };
      if (task.startsWith("Extract evidence")) {
        peak = Math.max(peak, ++active);
        await Bun.sleep(1);
        active--;
        if (invalid && (input as { thread: { id: string } }).thread.id === "thread-0") return {};
        return { evidence: "The claim is still held." };
      }
      finals++;
      return { context: "Claim still held.", action: "Release claim." };
    }, { concurrency: 3, query: async request => response(request), progress: async detail => { progress.push(detail); } });
    expect(peak).toBe(3);
    expect(finals).toBe(invalid ? 1 : 2);
    expect(result.plan.actions).toHaveLength(2);
    expect(progress.at(-1)).toMatch(/2 of 2 actions ready · [1-9]\d* evidence batches summarized/);
    if (invalid) {
      expect(result.plan.actions[0]!.context).toContain("evidence note failed validation");
      expect(result.plan.archiveSourceIds).toEqual([]);
      expect(result.plan.retainedSources).toHaveLength(sources.length);
    }
  }
});

test("1,000 messages are discovered in bounded batches with no mailbox cap", async () => {
  const sources = Array.from({ length: 1000 }, (_, index) => source(`s-${index}`));
  const seen: string[] = [];
  const result = await planCatalogueCatchup(sources, async (_task, input) => {
    const batch = input as { overview: Array<{ id: string }> };
    expect(batch.overview.length).toBeLessThanOrEqual(64);
    expect(Buffer.byteLength(JSON.stringify(input))).toBeLessThanOrEqual(100_000);
    seen.push(...batch.overview.map(row => row.id));
    return { threads: [] };
  }, { query: async request => response(request, "unrelated") });
  expect(new Set(seen).size).toBe(1000);
  expect(result.metrics.discoveryBatches).toBe(16);
  expect(result.plan.archiveSourceIds).toHaveLength(1000);
});

test("health notices bypass both models and become exactly one action", async () => {
  const sources = Array.from({ length: 200 }, (_, index) => ({ ...source(`health-${index}`),
    subject: "[coleo] Infrastructure health issues detected" }));
  const result = await planCatalogueCatchup(sources, async () => { throw new Error("Brain must not be called"); },
    { query: async () => { throw new Error("JEV must not be called"); } });
  expect(result.plan.actions).toHaveLength(1);
  expect(result.plan.actions[0]!.sourceIds).toHaveLength(200);
  expect(result.plan.archiveSourceIds).toHaveLength(200);
  expect(result.metrics.brainCalls + result.metrics.jevRequests).toBe(0);
});

test("cross-batch duplicate threads reconcile a later resolution without losing evidence", async () => {
  const sources = [source("request", 1), source("answer", 2, false)];
  let proposals = 0;
  const result = await planCatalogueCatchup(sources, async task => task.startsWith("Propose") ? { threads: [{ ...thread, title: `Claim release ${++proposals}` }] }
    : { matches: [{ leftId: "thread-0", rightId: "thread-1" }] }, { batchMessages: 1,
      query: async request => response(request, (request.state.message as { id: string }).id === "answer" ? "resolved" : "open") });
  expect(result.plan.actions).toEqual([]);
  expect(result.plan.closedTopics).toHaveLength(1);
  expect(result.plan.closedTopics![0]!.sourceIds).toEqual(["request", "answer"]);
  expect(result.plan.archiveSourceIds).toEqual(["request"]);
});

test("reconciliation constrains each side and skips invalid pairs while applying valid matches", async () => {
  const pageSize = CATCHUP_DEFAULTS.threadPageSize;
  const threads = Array.from({ length: pageSize + 2 }, (_, i) => ({ ...thread, id: `thread-${i}`, kind: "decision" as const }));
  const origins = threads.map((_, i) => Math.floor(i / pageSize));
  const valid = { leftId: threads[0]!.id, rightId: threads[pageSize]!.id };
  const reversed = { leftId: threads[pageSize + 1]!.id, rightId: threads[1]!.id };
  const unknown = { leftId: valid.leftId, rightId: "unknown" };
  const canonical = await reconcileCatchupThreads(threads, origins, async (_task, input, schema) => {
    const page = input as { left: typeof threads; right: typeof threads };
    if (page.left[0]!.id === page.right[0]!.id) return { matches: [] };
    expect(schema?.safeParse({ matches: [valid] }).success).toBe(true);
    expect(schema?.safeParse({ matches: [reversed] }).success).toBe(false);
    expect(schema?.safeParse({ matches: [unknown] }).success).toBe(false);
    // Simulate a provider returning invalid IDs despite the request schema.
    return { matches: [reversed, unknown, valid] };
  }, async () => {});
  for (const { id } of threads) expect(canonical.get(id)).toBe(id === valid.rightId ? valid.leftId : id);
});

test("parallel page comparisons respect the limit, skip incompatible pages, and preserve serial merge order", async () => {
  const size = CATCHUP_DEFAULTS.threadPageSize;
  const threads = Array.from({ length: 3 * size + 1 }, (_, i) => ({ ...thread, id: String(i),
    kind: i === 3 * size ? "bug" as const : "decision" as const }));
  const origins = threads.map((_, i) => Math.floor(i / size));
  const progress: string[] = [];
  const lastPairFinished = Promise.withResolvers<void>();
  let active = 0;
  let peak = 0;
  const canonical = await reconcileCatchupThreads(threads, origins, async (_task, input) => {
    const { left, right } = input as { left: typeof threads; right: typeof threads };
    const first = left[0]!.id;
    const second = right[0]!.id;
    expect(second).not.toBe(String(3 * size));
    peak = Math.max(peak, ++active);
    // Both cross-page proposals reference the same right ID. Reverse their completion order.
    if (first === "0" && second === String(2 * size)) await lastPairFinished.promise;
    else await Promise.resolve();
    active--;
    return { matches: second === String(size) ? [] : [{ leftId: first, rightId: second }] };
  }, async detail => {
    progress.push(detail);
    if (detail.endsWith("3 of 6")) lastPairFinished.resolve();
  }, {}, 2);
  expect(peak).toBe(2);
  expect(progress).toEqual([0, 1, 2, 3, 4, 5, 6].map(n => `Reconciling thread batches · ${n} of 6`));
  for (const id of ["0", String(size), String(2 * size)]) expect(canonical.get(id)).toBe(String(size));
  expect(canonical.get(String(3 * size))).toBe(String(3 * size));
});

test("more than 48 independent threads use bounded JEV scope pages without dropping threads", async () => {
  let discovery = 0;
  const result = await planCatalogueCatchup([source("a"), source("b")], async (task, input) => {
    expect(Buffer.byteLength(JSON.stringify(input))).toBeLessThanOrEqual(100_000);
    if (task.startsWith("Reconcile")) return { matches: [] };
    const batch = discovery++;
    return { threads: Array.from({ length: 30 }, (_, index) => ({ ...thread,
      title: `Decision ${batch * 30 + index}`, kind: "decision", includes: "Independent requirement ".repeat(8) })) };
  }, { batchMessages: 1, query: async request => {
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(60_000);
    return response(request, "resolved");
  } });
  expect(result.threads).toHaveLength(60);
  expect(result.plan.resolvedTopics).toBe(60);
});

test("health notice content is absent from mixed-mailbox model inputs", async () => {
  const marker = "health-only-private-marker";
  const result = await planCatalogueCatchup([source("ordinary"), { ...source("health"),
    subject: "[coleo] Infrastructure health issues detected", body: marker }], async (_task, input) => {
    expect(JSON.stringify(input)).not.toContain(marker);
    return { threads: [] };
  }, { query: async request => {
    expect(JSON.stringify(request)).not.toContain(marker);
    return response(request, "unrelated");
  } });
  expect(result.plan.actions).toHaveLength(1);
  expect(result.plan.archiveSourceIds).toHaveLength(2);
});

test("read context can resolve unread reports and input messages remain unchanged", async () => {
  const sources = [source("a", 1), { ...source("b", 2, false), body: "The claim was released." }];
  const before = JSON.stringify(sources);
  const result = await planCatalogueCatchup(sources, async () => ({ threads: [thread] }), { query: async request =>
    response(request, (request.state.message as { id: string }).id === "b" ? "resolved" : "open") });
  expect(result.plan.resolvedTopics).toBe(1);
  expect(result.plan.closedTopics![0]!.sourceIds).toEqual(["a", "b"]);
  expect(JSON.stringify(sources)).toBe(before);
});

test("a weak informational update alone does not open a decision", () => {
  const weak = { ...decision("a", "uncertain"), selected: "informational" as const, probability: .52 };
  expect(reduceCatalogueThread([weak], [source("a")]).status).toBe("informational");
  expect(reduceCatalogueThread([decision("a", "open"), { ...weak, sourceId: "b" }], [source("a"), source("b", 2)]))
    .toMatchObject({ status: "open", review: false });
});

test("same-batch paraphrases coalesce without bridging incompatible bugs", async () => {
  const proposals = [["first", "bug-A"], ["bridge", ""], ["other", "bug-C"]].map(([id, bug]) =>
    ({ ...thread, kind: "bug" as const, id: id!, bugIds: bug ? [bug] : [] }));
  const groups = await reconcileCatchupThreads(proposals, [0,0,0], async () => ({
    matches: [{ leftId: "first", rightId: "bridge" }, { leftId: "bridge", rightId: "other" }],
  }), async () => {});
  expect(groups.get("bridge")).toBe("first");
  expect(groups.get("other")).toBe("other");
});
