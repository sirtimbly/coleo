import type { ProposedCatchupThread } from "./inbox-catchup-catalogue";
import type { CatchupSource } from "../workbench/inbox-catchup";
import type { CatchupMessageFacts } from "./inbox-catchup-facts";

const terms = (value: string) => new Set(value.toLowerCase().match(/[a-z0-9][a-z0-9_-]{3,}/g) ?? []);

/** Shortlist ambiguous decisions using discriminating terms. Exact incident and entity
 * matches remain eligible. Short replies with no useful signal receive the full evaluation. */
export function candidateSelector(threads: ProposedCatchupThread[], sources: readonly CatchupSource[]) {
  const words = new Map(threads.map(t => [t.id, terms([t.title, t.includes, ...t.files].join(" "))]));
  const counts = new Map<string, number>();
  for (const set of words.values()) for (const word of set) counts.set(word, (counts.get(word) ?? 0) + 1);
  const byMessage = new Map(sources.filter(s => s.headers?.["message-id"]).map(s => [s.headers!["message-id"], s]));
  return (eligible: ProposedCatchupThread[], source: CatchupSource, facts?: CatchupMessageFacts) => {
    if (eligible.length <= 12) return eligible;
    const parent = byMessage.get(source.headers?.["in-reply-to"]);
    const text = terms([source.subject, source.body, parent?.subject, parent?.body].filter(Boolean).join(" "));
    const pinned: ProposedCatchupThread[] = [];
    const ranked: Array<{ thread: ProposedCatchupThread; score: number }> = [];
    for (const thread of eligible) {
      if (!["decision", "other"].includes(thread.kind) || thread.taskIds.some(id => facts?.taskIds.includes(id))
          || thread.bugIds.some(id => facts?.bugIds.includes(id))) {
        pinned.push(thread);
        continue;
      }
      let score = 0;
      for (const word of words.get(thread.id)!) {
        const frequency = counts.get(word)!;
        if (text.has(word) && frequency <= threads.length / 2) score += Math.log(threads.length / frequency);
      }
      if (score > 0) ranked.push({ thread, score });
    }
    if (!ranked.length) return eligible;
    ranked.sort((a, b) => b.score - a.score || a.thread.id.localeCompare(b.thread.id));
    return [...pinned, ...ranked.slice(0, 12).map(row => row.thread)];
  };
}
