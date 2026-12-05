import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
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
const VERSION = 1;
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
  status: "pending", detail: "Preparing action threads from original messages", threads: [], sources: [], needsReview: [] });
const indexPath = (root: string) => join(root, "inbox-action-threads", "index.json");

async function readIndex(root: string): Promise<PreparedIndex | null> {
  try {
    const index = JSON.parse(await readFile(indexPath(root), "utf8")) as PreparedIndex;
    if (index.version !== VERSION) return null;
    if (!index.view || !index.cache || !Array.isArray(index.catalogue) || !index.fingerprints || !index.canonical) {
      throw new Error("Invalid action-thread index. Original messages are unchanged.");
    }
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
  const revision = actionFingerprint({ fingerprints, generation: input.generation, version: VERSION,
    locations: input.sources.map(({ id, unread, mailbox }) => ({ id, unread, mailbox })) });
  const now = new Date().toISOString();
  if (previous?.view.revision === revision) {
    const view: InboxActionThreads = { ...previous.view, status: "ready", error: undefined, checkedAt: now,
      detail: "Current messages and system facts checked; no interpretation changes" };
    await writeIndex(root, { ...previous, view });
    return view;
  }
  const changedSourceIds = new Set(input.sources.filter(source => previous?.fingerprints[source.id] !== fingerprints[source.id]).map(source => source.id));
  const models = cachedActionModels(input.brain, input.query, previous?.cache ?? { model: {}, questions: {} });
  const result = await planCatalogueCatchup(input.sources, models.brain, {
    facts: input.facts, query: models.query, inputBytes: input.inputBytes, batchMessages: input.batchMessages,
    progress: input.progress, includeRead: true,
    prepared: { threads: saved?.catalogue ?? [], canonical: saved?.canonical ?? {}, changedSourceIds },
  });
  const sources = input.sources.map(({ id, subject, from, timestamp, mailbox, unread }) => ({ id, subject, from, timestamp, mailbox, unread }));
  const currentIds = new Set(sources.map(source => source.id));
  const previousThreads = new Map(saved?.view.threads.map(thread => [thread.id, thread]));
  const views = result.threadViews.map(thread => {
    const old = previousThreads.get(thread.id);
    const updatedAt = old && actionFingerprint({ ...old, updatedAt: undefined }) === actionFingerprint(thread) ? old.updatedAt : now;
    return { ...thread, updatedAt };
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
  const assessments = result.messageAssessments.filter(item => !item.archiveConfident && input.sources.some(source => source.id === item.sourceId && source.mailbox === "inbox"));
  const view: InboxActionThreads = { revision, preparedAt: now, checkedAt: now, status: "ready",
    detail: `Prepared action threads; ${changedSourceIds.size} new or changed messages processed`,
    threads: views.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)), sources,
    needsReview: assessments.map(item => ({ sourceId: item.sourceId, reason: item.retainReason ?? "Original needs review." })) };
  await writeIndex(root, { version: VERSION, generation: input.generation, fingerprints,
    catalogue: result.threads, canonical: result.canonical, cache: models.cache, view });
  return view;
}

interface Work { promise?: Promise<void>; detail: string; error?: string; lastStarted: number }
const workers = new Map<string, Work>();

export async function readActionThreads(root: string): Promise<InboxActionThreads> {
  const view = (await readIndex(root))?.view ?? emptyView();
  const work = workers.get(root);
  return { ...view, status: work?.promise ? "updating" : work?.error ? "error" : view.status,
    detail: work?.promise ? work.detail : view.detail, ...(work?.error ? { error: work.error } : {}) };
}

/** Called by Brain ticks and the visible Inbox. Coalesce bursts and retry failures with backoff. */
export function requestActionThreadRefresh(root: string): void {
  const prior = workers.get(root);
  if (prior?.promise || prior && Date.now() - prior.lastStarted < (prior.error ? 60_000 : 15_000)) return;
  const work: Work = { lastStarted: Date.now(), detail: "Checking for new mail and changed system facts" };
  workers.set(root, work);
  work.promise = (async () => {
    const release = await lockCatchup(root, crypto.randomUUID());
    try {
      const sources = await snapshotCatchup(root, { continuous: true });
      const facts = readCatchupFacts(root, sources);
      const settings = await readCatchupSettings(root);
      const config = await resolveBrainModelConfig((await loadConfig()).brain);
      const generation = actionFingerprint({ version: VERSION, provider: config.provider, model: config.model, baseUrl: config.baseUrl, evaluator: "jev-latest" });
      const brain = createCatchupModel({ config, maxInputBytes: Math.max(480_000, settings.inputBytes + 64_000), maxCompletionTokens: 16_384 });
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
