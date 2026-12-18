import { Bot, Brain, Bug, ClipboardList, GitBranch, Lightbulb, Mail, ShieldCheck, TriangleAlert } from 'lucide-react';

import { isInvestigationReview } from './inbox-review-copy';

import type { LucideIcon } from 'lucide-react';
import type { InboxActionSource } from '../../../../server/src/workbench/inbox-action-threads';
import type { InboxDecision } from '../../../../server/src/workbench/inbox-decision-queue';

const RESOURCES = {
  bug: { label: 'Bug', icon: Bug },
  task: { label: 'Task', icon: ClipboardList },
  discovery: { label: 'Discovery', icon: Lightbulb },
  plan: { label: 'Plan', icon: GitBranch },
  validation: { label: 'Validation', icon: ShieldCheck },
  problem: { label: 'Problem', icon: TriangleAlert },
  mail: { label: 'Mail', icon: Mail },
} as const;

type Resource = keyof typeof RESOURCES;

function resourceFor(row: InboxDecision, source?: InboxActionSource): Resource {
  const first = row.blockers[0];
  if (first?.kind === 'planning') return 'plan';
  if (first) {
    if (row.blockers.some(task => task.resource !== first.resource)) return 'task';
    if (first.resource === 'bug' || first.resource === 'discovery') return first.resource;
    if (!first.resource && row.blockers.every(task => task.id.startsWith('bug-investigate-'))) return 'bug';
    if (row.blockers.every(task => /^(verify|validate)-/.test(task.id))) return 'validation';
    return first.resource ?? 'task';
  }
  const type = source?.messageType ?? '';
  if (row.thread?.kind === 'bug' || type.startsWith('bug-')) return 'bug';
  if (type === 'discovery' || type === 'tool-discovery') return 'discovery';
  if (type === 'task-review-request' || type === 'verification-task-created') return 'validation';
  if (type === 'planning-error') return 'plan';
  if (row.thread?.kind === 'operator_recovery' || row.thread?.kind === 'stale_claim'
    || ['issues-found', 'arm-stuck', 'infrastructure-alert'].includes(type)) return 'problem';
  return row.thread?.relatedTaskIds?.length || type.startsWith('task-') ? 'task' : 'mail';
}

function senderFor(row: InboxDecision, source?: InboxActionSource) {
  const from = source?.from.trim();
  if (row.blockers.length) {
    if (row.blockers.every(task => task.requestedBy === 'brain' || task.kind === 'planning' || task.kind === 'approval')) {
      return { icon: Brain, label: 'Brain' };
    }
    return;
  }
  if (!from) return;
  const address = (from.match(/<([^>]+)>/)?.[1] ?? from).toLowerCase();
  if (address === 'brain' || address === 'brain@coleo.local') return { icon: Brain, label: 'Brain' };
  if (address === 'arm' || address === 'arm@coleo.local') return { icon: Bot, label: 'Arm' };
  return { icon: Mail, label: from };
}

export interface DecisionCard {
  resource: Resource;
  label: string;
  icon: LucideIcon;
  sender?: { icon: LucideIcon; label: string };
  arm?: string;
}

export function decisionCard(row: InboxDecision, sources: ReadonlyMap<string, InboxActionSource>): DecisionCard {
  const thread = row.thread;
  // Prefer the request over a more recent reminder or outbound response.
  const source = thread && (sources.get(thread.replySourceId ?? '') ?? thread.sourceIds
    .map(id => sources.get(id)).filter(item => item?.mailbox === 'inbox')
    .sort((a, b) => (b?.timestamp ?? '').localeCompare(a?.timestamp ?? ''))[0]);
  const resource = resourceFor(row, source);
  const sender = senderFor(row, source);
  const first = row.blockers[0];
  const reviewers = new Set(row.blockers.map(task => task.reviewArm).filter(Boolean));
  let arm: string | undefined;
  if (reviewers.size > 1) {
    arm = `${reviewers.size} reviewing arms`;
  } else if (first?.reviewArm && row.blockers.every(task => task.reviewArm === first.reviewArm)) {
    arm = `${first.kind === 'approval' && !isInvestigationReview(first) ? 'Validated' : 'Reviewed'} by ${first.reviewArm}`;
  } else if (!first && source?.reportedBy && !['brain', 'human', 'system'].includes(source.reportedBy.toLowerCase())) {
    arm = `Arm · ${source.reportedBy}`;
  }
  return { resource, ...RESOURCES[resource], sender, arm };
}
