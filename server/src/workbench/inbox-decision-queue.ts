import type { InboxActionThread, InboxBlocker } from "./inbox-action-threads";

export interface InboxDecision {
  id: string;
  title: string;
  blockers: InboxBlocker[];
  thread?: InboxActionThread;
}

/** Only attach a current blocker to an unambiguous decision backed by its own task mail.
 * Each task keeps its own reason, revision and explicit response. */
export function inboxDecisionQueue(blockers: InboxBlocker[], threads: InboxActionThread[]): InboxDecision[] {
  const entries = threads.map((thread): InboxDecision => ({ id: thread.id, title: thread.title, thread, blockers: [] }));
  const grouped = new Map<string, InboxDecision>();
  for (const blocker of blockers) {
    const matches = blocker.kind === "blocked" ? entries.filter(entry => entry.thread?.kind === "decision" &&
      !entry.thread.review && entry.thread.relatedTaskIds?.includes(blocker.id)) : [];
    if (matches.length === 1) {
      matches[0]!.blockers.push(blocker);
      continue;
    }
    // A shared reason can be reviewed together. Approvals always retain separate identities.
    const key = blocker.kind === "blocked" && blocker.reason.trim() ? `reason:${blocker.reason.trim()}` : `task:${blocker.id}`;
    const previous = grouped.get(key);
    if (previous) {
      previous.blockers.push(blocker);
      previous.title = blocker.reason.length <= 120 ? blocker.reason : `${blocker.reason.slice(0, 117)}…`;
    }
    else grouped.set(key, { id: `gate:${key}`, title: blocker.subject, blockers: [blocker] });
  }
  const rank = (entry: InboxDecision) => {
    if (entry.blockers.some(g => g.kind === "planning")) return 0;
    if (entry.blockers.some(g => g.priority === "critical")) return 1;
    if (entry.blockers.some(g => g.priority === "high")) return 2;
    if (entry.blockers.some(g => g.kind === "approval")) return 3;
    if (entry.blockers.length) return entry.blockers.every(g => g.priority === "low") ? 5 : 4;
    return entry.thread?.review ? 7 : 6;
  };
  const impact = (entry: InboxDecision) => entry.blockers.length + Math.max(0, ...entry.blockers.map(g => g.dependents));
  const since = (entry: InboxDecision) => entry.blockers.map(g => g.waitingSince).sort()[0] ?? entry.thread?.updatedAt ?? "";
  return [...grouped.values(), ...entries].sort((a, b) => rank(a) - rank(b) || impact(b) - impact(a) ||
    (a.blockers.length ? since(a).localeCompare(since(b)) : since(b).localeCompare(since(a))) || a.title.localeCompare(b.title));
}

// Keep the request verbatim. Older investigation notes often put it after the evidence.
export function blockerExcerpt(reason: string): string {
  if (reason.length <= 420) return reason;
  const sentences = reason.trim().split(/(?<=[.!?])\s+|\n+/);
  const request = sentences.reverse().find(sentence =>
    /\b(?:owner decision|operator decision|decision (?:needed|required)|approval (?:needed|required))\s*:/i.test(sentence)
  );
  const excerpt = request ?? reason.trim();
  return excerpt.length <= 420 ? excerpt : excerpt.slice(0, 419).replace(/\s+\S*$/, '') + '…';
}
