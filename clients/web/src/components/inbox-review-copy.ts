import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

export function isInvestigationReview(task: InboxBlocker): boolean {
  return task.kind === 'approval' && task.id.startsWith('bug-investigate-');
}

// Keep qualifications in the arm's own words. Only move standalone technical references into details.
export function reviewExcerpt(text: string): string {
  const prose = text.trim().split(/(?<=[.!?])\s+|\n+/)
    .filter(line => !/^(?:(?:Diagnosed|Validated) bug-[\w-]+(?: at [\da-f]+)?|Commit [\da-f]{7,40})\.?$/i.test(line));
  return prose.join(' ') || text;
}

export function reportedBehavior(report: string): { observation: string; steps?: string } {
  const body = reviewExcerpt(report).replace(/^(?:Chrome|Firefox|Safari) [^:]*\.html[^:]*:\s*/i, '');
  const [first, ...rest] = body.split(/(?<=[.!?])\s+/);
  const split = first.lastIndexOf(' → ');
  if (split > 0 && /\b(?:fails|keeps|loses|remains|instead|cannot|doesn't|disables)\b/i.test(first.slice(split))) {
    return { steps: first.slice(0, split), observation: body.slice(split + 3) };
  }
  if (rest.length && /^(?:type|press|click|focus|open|select|tap|enter|navigate)\b/i.test(first)) {
    return { steps: first, observation: rest.join(' ') };
  }
  return { observation: body };
}
