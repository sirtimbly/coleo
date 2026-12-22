import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TypeSafeClient } from "@typesafe-ai/sdk";
import { loadConfig } from "../config";
import { lockCatchup, snapshotCatchup } from "../mail/inbox-catchup-store";
import { actionFingerprint, cachedActionModels } from "./inbox-action-cache";
import { factsForMessage, readCatchupFacts } from "./inbox-catchup-facts";
import { planCatalogueCatchup } from "./inbox-catchup-catalogue";
import { createCatchupModel } from "./inbox-catchup-model";
import { readCatchupSettings } from "./inbox-catchup-settings";
import { resolveBrainModelConfig } from "./model-config";
import type { EntryType } from "@typesafe-ai/sdk";
import type { ActionCache } from "./inbox-action-cache";
import type { CatchupFacts } from "./inbox-catchup-facts";
import type { CatchupModel } from "./inbox-catchup-model";
import type { JevCatchupQuery } from "./inbox-catchup-questions";
import type { ProposedCatchupThread } from "./inbox-catchup-catalogue";
import type { CatchupSnapshot } from "../mail/inbox-catchup-store";
import type { InboxActionThreads } from "../workbench/inbox-action-threads";

// Bump when interpretation policies, schemas or system prompts change.
const VERSION = 2;
interface PreparedIndex {
  version: number;
  generation: string;
  fingerprints: Record<string, string>;
  catalogue: ProposedCatchupThread[];
  canonical: Record<string, string>;
  cache: ActionCache;
  view: InboxActionThreads;
}

const emptyView = (): InboxActionThreads => ({ revision: null, preparedAt: null, checkedAt: null,
  status: "pending", detail: "Mail has not been analyzed yet.", threads: [], sources: [], needsReview: [] });
const indexPath = (root: string) => join(root, "inbox-action-threads", "index.json");

// Index files are replaced atomically. Reuse the parsed index while that file is current.
const loaded = new Map<string, { stamp: string; index: PreparedIndex }>();
async function readIndex(root: string): Promise<PreparedIndex | null> {
  try {
    const path = indexPath(root);
    const info = await stat(path);
    const stamp = `${info.ino}:${info.mtimeMs}:${info.size}`;
    const prior = loaded.get(root);
    if (prior?.stamp === stamp) return prior.index;
    const index = JSON.parse(await readFile(path, "utf8")) as PreparedIndex;
    if (index.version !== VERSION) return null;
    if (!index.view || !index.cache || !Array.isArray(index.catalogue) || !index.fingerprints || !index.canonical) {
      throw new Error("Invalid action-thread index. Original messages are unchanged.");
    }
    loaded.set(root, { stamp, index });
    return index;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeIndex(root: string, index: PreparedIndex): Promise<void> {
  const directory = join(root, "inbox-action-threads");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = `${indexPath(root)}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(index), { mode: 0o600 });
  await rename(temporary, indexPath(root));
}

export interface ActionIndexDependencies {
  sources: CatchupSnapshot[];
  facts: CatchupFacts;
  brain: CatchupModel;
  query: JevCatchupQuery;
  generation: string;
  inputBytes?: number;
  batchMessages?: number;
  progress?: (detail: string) => Promise<void>;
}

/** A transaction on derived data only. Neither this function nor its caller moves mail. */
export async function prepareActionIndex(root: string, input: ActionIndexDependencies): Promise<InboxActionThreads> {
  const saved = await readIndex(root);
  const previous = saved?.generation === input.generation ? saved : null;
  const fingerprints = Object.fromEntries(input.sources.map(source => [source.id, actionFingerprint({
    content: source.hash, facts: factsForMessage(input.facts, source.id),
  })]));
  // Rebuild derived task links from cached judgments when the display projection changes.
  const revision = actionFingerprint({ fingerprints, generation: input.generation, version: VERSION, projectionVersion: 3,
    locations: input.sources.map(({ id, unread, mailbox }) => ({ id, unread, mailbox })) });
  const now = new Date().toISOString();
  if (previous?.view.revision === revision) {
    const view: InboxActionThreads = { ...previous.view, status: "ready", error: undefined, checkedAt: now,
      detail: "Current messages and system facts checked; no interpretation changes" };
    previous.view = view;
    return view;
  }
  const changedSourceIds = new Set(input.sources.filter(source => previous?.fingerprints[source.id] !== fingerprints[source.id]).map(source => source.id));
  const models = cachedActionModels(input.brain, input.query, previous?.cache ?? { model: {}, questions: {} });
  const result = await planCatalogueCatchup(input.sources, models.brain, {
    facts: input.facts, query: models.query, inputBytes: input.inputBytes, batchMessages: input.batchMessages,
    progress: input.progress, includeRead: true,
    prepared: { threads: saved?.catalogue ?? [], canonical: saved?.canonical ?? {}, changedSourceIds },
  });
  const sources = input.sources.map(({ id, subject, from, timestamp, mailbox, unread, headers }) => ({
    id, subject, from, timestamp, mailbox, unread,
    messageType: headers?.["x-coleo-type"],
    reportedBy: headers?.["x-coleo-from"],
  }));
  const currentIds = new Set(sources.map(source => source.id));
  const previousThreads = new Map(saved?.view.threads.map(thread => [thread.id, thread]));
  const evidenceById = new Map(sources.map(source => [source.id, source]));
  const catalogue = new Map(result.threads.map(thread => [thread.id, thread]));
  const views: InboxActionThreads["threads"] = result.threadViews.map(thread => {
    const updatedAt = thread.sourceIds.map(id => evidenceById.get(id)?.timestamp ?? "").sort().at(-1) || now;
    const proposal = catalogue.get(thread.id);
    const openings = new Set(result.decisions.filter(d => d.threadId === thread.id &&
      (d.effect === "open" || d.effect === "reopened")).map(d => d.sourceId));
    const requests = input.sources.filter(source => source.mailbox === "inbox" && openings.has(source.id));
    const replySource = requests.filter(source => ["task-review-request", "task-blocked-human", "approval-request"]
      .includes(source.headers?.["x-coleo-type"] ?? "")).at(-1) ?? requests.at(-1);
    // A canonical decision can receive a later blocker from a task absent from its original proposal.
    const relatedTaskIds = [...new Set(requests.flatMap(source => {
      const id = source.headers?.["x-coleo-task-id"];
      return id && (proposal?.taskIds.includes(id) || source.headers?.["x-coleo-type"] === "task-blocked-human")
        ? [id] : [];
    }))];
    return { ...thread, relatedTaskIds, kind: thread.id === "infrastructure-health" ? "coleo_runtime" as const : proposal?.kind, replySourceId: replySource?.id ?? (thread.status === "open" ? thread.sourceIds.findLast(id => evidenceById.get(id)?.mailbox === "inbox") : undefined), updatedAt };
  });
  // Keep identity/evidence when facts suppress historical notices. No vanished
  // classification may silently turn an independent human approval into a closure.
  for (const old of previousThreads.values()) {
    if (views.some(view => view.id === old.id) || result.canonical[old.id] && result.canonical[old.id] !== old.id) continue;
    const sourceIds = old.sourceIds.filter(id => currentIds.has(id));
    if (!sourceIds.length) continue;
    const suppressed = sourceIds.every(id => input.facts.messages[id]?.disposition === "no_operator_action");
    views.push({ ...old, sourceIds, status: suppressed ? "informational" : old.status,
      review: !suppressed, action: suppressed ? "" : old.action,
      context: suppressed ? "Current system facts no longer require an operator intervention for these notices."
        : "Previous interpretation needs review against the updated originals. " + old.context.slice(0, 650), updatedAt: now });
  }
  const inboxIds = new Set(sources.filter(source => source.mailbox === "inbox").map(source => source.id));
  const represented = new Set(views.filter(view => view.status === "open").flatMap(thread => thread.sourceIds));
  const assessments = result.messageAssessments.filter(item => inboxIds.has(item.sourceId) &&
    (item.operatorNeeded === null ? !item.archiveConfident :
      item.operatorNeeded >= .5 && ((item.uncovered ?? 0) >= .5 || !represented.has(item.sourceId))));
  const view: InboxActionThreads = { revision, preparedAt: now, checkedAt: now, status: "ready",
    detail: `Prepared action threads; ${changedSourceIds.size} new or changed messages processed`,
    threads: views.sort((a, b) => Number(a.review) - Number(b.review) || b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title)), sources,
    needsReview: assessments.map(item => ({ sourceId: item.sourceId, reason: item.retainReason ?? "Original needs review." })) };
  await writeIndex(root, { version: VERSION, generation: input.generation, fingerprints,
    catalogue: result.threads, canonical: result.canonical, cache: models.cache, view });
  return view;
}

interface Work { promise?: Promise<void>; detail: string; error?: string }
const workers = new Map<string, Work>();

export async function readActionThreads(root: string): Promise<InboxActionThreads> {
  const view = (await readIndex(root))?.view ?? emptyView();
  const work = workers.get(root);
  return { ...view, status: work?.promise ? "updating" : work?.error ? "error" : view.status,
    detail: work?.promise ? work.detail : view.detail, ...(work?.error ? { error: work.error } : {}) };
}

/** Only explicit analysis requests start paid work. Concurrent requests share the running job. */
export function requestActionThreadRefresh(root: string): void {
  const prior = workers.get(root);
  if (prior?.promise) return;
  const work: Work = { detail: "Checking for new mail and changed system facts" };
  workers.set(root, work);
  work.promise = (async () => {
    const release = await lockCatchup(root, crypto.randomUUID(), "index");
    try {
      const sources = await snapshotCatchup(root, { continuous: true });
      const facts = readCatchupFacts(root, sources);
      const settings = await readCatchupSettings(root);
      const config = resolveBrainModelConfig((await loadConfig(root)).brain);
      const generation = actionFingerprint({ version: VERSION, provider: config.provider, model: config.model, baseUrl: config.baseUrl, evaluator: "jev-latest" });
      const brain = createCatchupModel({ config, maxInputBytes: Math.max(480_000, settings.inputBytes + 64_000),
        maxCompletionTokens: 16_384,
        onUsage: usage => console.info("[inbox-action-threads] Brain model usage", { root, ...usage }),
      });
      let client: TypeSafeClient | undefined;
      await prepareActionIndex(root, { sources, facts, generation, brain, ...settings,
        progress: async detail => { work.detail = detail; },
        query: request => {
          const apiKey = process.env.JEV_API_KEY || process.env.TYPESAFE_API_KEY;
          if (!apiKey) throw new Error("Configure JEV_API_KEY or TYPESAFE_API_KEY to prepare action threads. Raw messages remain available.");
          client ??= new TypeSafeClient({ apiKey, baseURL: "https://api.typesafe.ai", logLevel: "off", timeout: 60_000, retry: { maxRetries: 2 } });
          return client.systemOne({ model: "jev-latest", state: request.state as EntryType, questions: request.questions }, { signal: AbortSignal.timeout(120_000) });
        },
      });
    } finally { await release(); }
  })().catch(error => { work.error = error instanceof Error ? error.message : "Unable to update action threads"; })
    .finally(() => { work.promise = undefined; });
}
