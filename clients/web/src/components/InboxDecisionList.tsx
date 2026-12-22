import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, Bot, Brain, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CirclePause, GitBranch,
  Inbox, MailQuestion, OctagonAlert, Search, ShieldCheck, X,
} from 'lucide-react';
import { useReviewEvidence, useReviewComment } from './inbox-review';
import { isInvestigationReview, reportedBehavior, reviewExcerpt } from './inbox-review-copy';
import { decisionCard } from './inbox-decision-card';

import type { DecisionCard } from './inbox-decision-card';
import type { InboxActionSource, InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';
import type { ReactNode } from 'react';
import type { InboxDecision } from '../../../../server/src/workbench/inbox-decision-queue';

const KINDS = {
  approval: { label: 'Approval requested', icon: ShieldCheck, filter: 'approvals' },
  blocked: { label: 'Blocked work', icon: OctagonAlert, filter: 'blockers' },
  planning: { label: 'Planning blocked', icon: GitBranch, filter: 'blockers' },
  review: { label: 'Check conflicting evidence', icon: MailQuestion, filter: 'mail' },
  decision: { label: 'Decision requested', icon: MailQuestion, filter: 'mail' },
} as const;
const FILTERS = { all: 'All', blockers: 'Blockers', approvals: 'Approvals', mail: 'Mail' };
type Filter = keyof typeof FILTERS;

function decisionKind(row: InboxDecision) {
  return row.blockers[0]?.kind ?? (row.thread?.review ? 'review' : 'decision');
}

function matches(row: InboxDecision, card: DecisionCard, term: string) {
  const contains = (value?: string) => value?.toLowerCase().includes(term);
  return !term || contains(card.label) || contains(card.sender?.label) || contains(card.arm)
    || contains(KINDS[decisionKind(row)].label) || contains(row.title) || contains(row.thread?.action) || contains(row.thread?.context)
    || row.blockers.some(task => contains(task.id) || contains(task.subject) || contains(task.reason));
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function DecisionMeta({ row, card }: { row: InboxDecision; card?: DecisionCard }) {
  const kind = decisionKind(row);
  const { label, icon } = KINDS[kind];
  const Icon = !card && kind === 'approval' ? CircleCheck : !card && kind === 'blocked' ? CirclePause : icon;
  const first = row.blockers[0];
  const priority = first?.priority;
  const since = row.blockers.map(task => task.waitingSince).sort()[0] ?? row.thread?.updatedAt;
  const date = since && new Date(since);
  return <span className="decision-meta" data-kind={kind}>
    {card && <span className="decision-resource" data-resource={card.resource}>
      <card.icon size={15} aria-hidden/>{card.label}
    </span>}
    <span className="decision-kind"><Icon size={15} aria-hidden/>{first && isInvestigationReview(first) ? 'Review findings' : label}</span>
    {!card && (priority === 'critical' || priority === 'high') &&
      <span className="decision-priority" data-priority={priority}>
        <ArrowUp size={13} strokeWidth={2.5} aria-hidden/>{priority} priority
      </span>}
    {row.blockers.length > 1 && <span>{row.blockers.length} tasks</span>}
    {date && Number.isFinite(date.getTime()) && <time dateTime={since} title={fullDate.format(date)}>
      {card ? shortDate.format(date) : (first ? 'Waiting since ' : 'Updated ') + fullDate.format(date)}
    </time>}
  </span>;
}

// Only fetch supplemental evidence for visible rows. The reader shares these queries.
function useVisibleCard() {
  const marker = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!marker.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, []);
  return { marker, visible };
}

function InvestigationPreview({ task }: { task: InboxBlocker }) {
  const { marker, visible } = useVisibleCard();
  const report = useReviewEvidence(task, visible)?.report;
  return <span ref={marker} className="decision-subject">
    {report ? reportedBehavior(report).observation : reviewExcerpt(task.reason)}
  </span>;
}

function LegacyReviewer({ task }: { task: InboxBlocker }) {
  const { marker, visible } = useVisibleCard();
  const approval = task.kind === 'approval';
  const name = useReviewComment(task, visible)?.name;
  return <span ref={marker} className="decision-reviewer">
    {name && <>
      {!approval && <span className="decision-sender"><Brain size={15} aria-hidden/>Brain</span>}
      <span className="decision-arm"><Bot size={15} aria-hidden/><span>{approval && !isInvestigationReview(task) ? 'Validated' : 'Reviewed'} by {name}</span></span>
    </>}
  </span>;
}

interface DecisionListProps {
  queue: InboxDecision[];
  sources: ReadonlyMap<string, InboxActionSource>;
  empty: string;
  onSelect: () => void;
  renderDetail: (row: InboxDecision) => ReactNode;
  children: ReactNode;
}

export function InboxDecisionList({ queue, sources, empty, onSelect, renderDetail, children }: DecisionListProps): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>();
  const term = search.trim().toLowerCase();
  const cards = new Map(queue.map(row => [row.id, decisionCard(row, sources)]));
  const matched = queue.filter(row => matches(row, cards.get(row.id)!, term));
  const counts = { all: matched.length, approvals: 0, blockers: 0, mail: 0 };
  for (const row of matched) counts[KINDS[decisionKind(row)].filter]++;
  const visible = matched.filter(row => filter === 'all' || KINDS[decisionKind(row)].filter === filter);
  const selectedId = selected === null ? null : visible.find(row => row.id === selected)?.id ?? visible[0]?.id;
  const current = useRef<HTMLButtonElement>(null);
  const stepping = useRef(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
    if (stepping.current) {
      current.current?.focus({ preventScroll: true });
      stepping.current = false;
    }
  }, [selectedId]);

  function select(id?: string | null) {
    onSelect();
    setSelected(id);
  }

  function step(row: InboxDecision) {
    stepping.current = true;
    select(row.id);
  }

  function filterQueue(next: Filter, text: string) {
    setFilter(next);
    setSearch(text);
    select();
    list.current?.scrollTo(0, 0);
  }

  return <div className="decision-body">
    <div className="decision-sidebar">
      <div className="decision-tools">
        <div className="decision-search">
          <Search size={16} aria-hidden/>
          <input type="search" aria-label="Search decisions" placeholder="Search decisions" value={search}
            onChange={event => filterQueue(filter, event.target.value)}/>
          {search && <button type="button" aria-label="Clear search" onClick={() => filterQueue(filter, '')}><X size={15}/></button>}
        </div>
        <div className="decision-filters" role="group" aria-label="Filter decisions">
          {(Object.keys(FILTERS) as Filter[]).map(key => {
            if (key === 'mail' && filter !== 'mail' && !queue.some(row => !row.blockers.length)) return null;
            return <button key={key} type="button" aria-pressed={key === filter} onClick={() => filterQueue(key, search)}>
              {FILTERS[key]} <span>{counts[key]}</span>
            </button>;
          })}
        </div>
      </div>
      <div ref={list} className="decision-scroll">
        {!visible.length && <div className="decision-empty">
          <Inbox size={28} strokeWidth={1.5} aria-hidden/>
          <p role="status">{term || filter !== 'all' ? 'No matching decisions.' : empty}</p>
          {(term || filter !== 'all') && <button type="button" onClick={() => filterQueue('all', '')}>Clear filters</button>}
        </div>}
        {visible.map((row, index) => {
          const expanded = selectedId === row.id;
          const first = row.blockers[0];
          const card = cards.get(row.id)!;
          const legacy = row.blockers.length === 1 && first.kind !== 'planning' && first.resource === undefined;
          const approval = first?.kind === 'approval';
          const investigation = first && isInvestigationReview(first);
          const urgent = first?.priority === 'high' || first?.priority === 'critical';
          const catalog = row.title.match(/\s+\[Catalog: ([^\]]+)\]$/);
          const subject = catalog ? row.title.slice(0, catalog.index) : row.title;
          return <article key={row.id} className="decision-item">
            <h2>
              <button type="button" ref={expanded ? current : undefined} className="decision-row"
                aria-expanded={expanded} onFocus={() => { if (expanded) setSelected(row.id); }}
                onClick={() => select(expanded ? null : row.id)}>
                <DecisionMeta row={row} card={card}/>
                {investigation && <InvestigationPreview task={first}/>}
                <span className={investigation ? 'decision-reference mt-1 block truncate text-xs text-muted-foreground' : 'decision-subject'}>
                  {card.resource === 'bug' ? subject.replace(/^Investigate Bug: /, '') : subject}
                </span>
                {(card.sender || card.arm || urgent || legacy) && <span className="decision-origin">
                  {card.sender && <span className="decision-sender" title={card.sender.label}>
                    <card.sender.icon size={15} aria-hidden/><span>{card.sender.label}</span>
                  </span>}
                  {card.arm && <span className="decision-arm" title={card.arm}>
                    <Bot size={15} aria-hidden/><span>{card.arm}</span>
                  </span>}
                  {legacy && <LegacyReviewer task={first}/>}
                  {urgent && <span className="decision-priority" data-priority={first.priority}>
                    <ArrowUp size={13} strokeWidth={2.5} aria-hidden/>{first.priority}
                  </span>}
                </span>}
                <ChevronDown className="decision-caret" size={16} aria-hidden/>
              </button>
            </h2>
            {expanded && <div className="decision-reader" onFocusCapture={() => setSelected(row.id)}>
              <div className="decision-reader-bar">
                <DecisionMeta row={row}/>
                <div className="decision-step">
                  <span>{index + 1} of {visible.length}</span>
                  <button type="button" aria-label="Previous decision" disabled={!index}
                    onClick={() => step(visible[index - 1])}><ChevronLeft size={18}/></button>
                  <button type="button" aria-label="Next decision" disabled={index === visible.length - 1}
                    onClick={() => step(visible[index + 1])}><ChevronRight size={18}/></button>
                </div>
              </div>
              <div className="decision-content">
                {!investigation && <div className={approval ? 'decision-catalog' : 'decision-title'}>{subject}</div>}
                {!investigation && catalog && <p className="decision-catalog">Catalog <code>{catalog[1]}</code></p>}
                {first && first.dependents > 0 && <p className="text-sm text-muted-foreground">
                  {first.dependents} dependent {first.dependents === 1 ? 'task' : 'tasks'}
                </p>}
                {renderDetail(row)}
              </div>
            </div>}
          </article>;
        })}
      </div>
      {children}
    </div>
    {!selectedId && <div className="decision-placeholder">
      <Inbox size={34} strokeWidth={1.4} aria-hidden/>
      {visible.length ? 'Select a decision to review.' : 'No decision selected.'}
    </div>}
  </div>;
}
