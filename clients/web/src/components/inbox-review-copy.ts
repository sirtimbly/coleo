import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

export function isInvestigationReview(task: InboxBlocker): boolean {
  return task.kind === 'approval' && task.id.startsWith('bug-investigate-');
}

// Quote the source. A successful review of a fix is not proof that the
// validator reproduced the original failure.
function sentences(text: string): string[] {
  return text.trim().split(/(?<=[.!?])\s+|\n+/);
}

export function reviewExcerpt(text: string): string {
  const lines = sentences(text);
  // Older validators often lead with a revision or a tree hash.
  const revision = /^(?:Diagnosed bug-|Validated (?:bug-|the (?:follow-up|\w+ fix) )|Clean v\d+ |Only [\w./-]+ differs ).*\b[a-f\d]{8,40}\b/i;
  const caveat = /\b(?:not|no|never|failed|couldn't|unable|reproduced|cannot|but|except|inconclusive)\b/i;
  while (lines.length > 1 && revision.test(lines[0]) && !caveat.test(lines[0])) lines.shift();
  const lead = lines[0].replace(/^Only [\w./-]+ differs from v\d+:\s*/i, '');
  const next = lines[1];
  return next && lead.length + next.length < 260 ? lead + ' ' + next : lead;
}

interface ReportedBehavior {
  observation: string;
  steps?: string;
}

export function reportedBehavior(report: string): ReportedBehavior {
  // Remove file references before picking the excerpt so the outcome fits.
  const body = report.trim().replace(/^Diagnosed bug-[\w-]+ at [a-f\d]+\.\s+/i, '')
    .replace(/^(?:Chrome|Firefox|Safari) [^:\n]*\/[^:\n]*\.html[^:\n]*:\s*/i, '')
    .split(/(?<=[.!?])\s+[\w./-]+\.\w+:\d+\s/)[0];
  const [first, ...rest] = sentences(body);
  // In a click path the last clause can describe the failure itself.
  const path = first.split(' → ');
  const result = path.at(-1) ?? '';
  if (path.length > 2 && /\b(?:disables|fails|keeps|loses|remains|instead|cannot|doesn't)\b/i.test(result)) {
    return { observation: [result, ...rest].slice(0, 2).join(' '), steps: path.slice(0, -1).join(' → ') };
  }
  if (rest.length && /^(?:type|press|click|focus|open|select|tap|enter|navigate)\b/i.test(first)) {
    return { observation: reviewExcerpt(rest.join(' ')), steps: first };
  }
  return { observation: reviewExcerpt(body) };
}
