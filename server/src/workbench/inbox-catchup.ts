export interface CatchupAction {
  title: string;
  context: string;
  action: string;
  sourceIds: string[];
  /** Most recent unread original that actually opened or reopened this decision. */
  requestSourceId?: string;
}
export interface CatchupJevMetrics {
  requests: number; questions: number; inputTokens: number; outputTokens: number;
  models: string[]; uncertainDecisions: number;
}
export interface CatchupPlan {
  actions: CatchupAction[];
  resolvedTopics: number;
  informationalTopics: number;
  applyPolicyVersion?: 2 | 3;
  archiveSourceIds?: string[];
  retainedSources?: Array<{ sourceId: string; reason: string }>;
  factsFingerprint?: string;
  closedTopics?: Array<{ title: string; status: "resolved" | "informational"; context: string; sourceIds: string[] }>;
  analysis?: { concurrency: number; modelCalls: number; extractionBatches: number;
    comparisonBatches: number; topics: number; durationMs: number;
    engine?: "catalogue"; jev?: CatchupJevMetrics };
}
export interface CatchupJob {
  id: string;
  status: "analyzing" | "review" | "applying" | "completed" | "failed" | "recovery_required";
  startedAt: string;
  detail: string;
  unreadCount: number;
  error?: string;
  plan?: CatchupPlan;
  archivedCount?: number;
  archiveSubjects?: Array<{ sourceId: string; subject: string }>;
  sourceSubjects?: Array<{ sourceId: string; subject: string }>;
}
export interface CatchupSource {
  id: string; from: string; subject: string; body: string; timestamp: string;
  unread: boolean; mailbox: "inbox" | "sent" | "archive";
  headers?: Record<string, string>;
}

/** Keep a visible original for every open action when compacting the raw mailbox. */
export function retainActionOriginals(plan: CatchupPlan, sources: readonly CatchupSource[]): void {
  if (plan.applyPolicyVersion !== 2 || !plan.archiveSourceIds || !plan.retainedSources) return;
  const archive = new Set(plan.archiveSourceIds);
  const unread = new Set(sources.filter(source => source.unread).map(source => source.id));
  for (const action of plan.actions) {
    const evidence = action.sourceIds.filter(id => unread.has(id));
    const request = action.requestSourceId;
    const candidates = request && evidence.includes(request) ? [request] : evidence;
    if (candidates.some(id => !archive.has(id))) continue;
    const original = candidates.at(-1);
    if (original && archive.delete(original)) {
      plan.retainedSources.push({ sourceId: original, reason: "Kept as the original for this open decision." });
    }
  }
  plan.archiveSourceIds = [...archive];
  plan.applyPolicyVersion = 3;
}
