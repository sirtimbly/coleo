import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CirclePause, GitBranch, Inbox,
  MailQuestion, Search, X,
} from 'lucide-react';

import type { ReactNode } from 'react';
import type { InboxDecision } from '../../../../server/src/workbench/inbox-decision-queue';

const KINDS = {
  approval: { label: 'Approval requested', icon: CircleCheck, filter: 'approvals' },
  blocked: { label: 'Blocked work', icon: CirclePause, filter: 'blockers' },
  planning: { label: 'Planning blocked', icon: GitBranch, filter: 'blockers' },
  review: { label: 'Check conflicting evidence', icon: MailQuestion, filter: 'mail' },
  decision: { label: 'Decision requested', icon: MailQuestion, filter: 'mail' },
} as const;
const FILTERS = { all: 'All', blockers: 'Blockers', approvals: 'Approvals', mail: 'Mail' };
type Filter = keyof typeof FILTERS;

function decisionKind(row: InboxDecision) {
  return row.blockers[0]?.kind ?? (row.thread?.review ? 'review' : 'decision');
}

function matches(row: InboxDecision, term: string) {
  const contains = (value?: string) => value?.toLowerCase().includes(term);
  return !term || contains(row.title) || contains(row.thread?.action) || contains(row.thread?.context)
    || row.blockers.some(task => contains(task.id) || contains(task.subject) || contains(task.reason));
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function DecisionMeta({ row, detail = false }: { row: InboxDecision; detail?: boolean }) {
  const kind = decisionKind(row);
  const { label, icon: Icon } = KINDS[kind];
  const first = row.blockers[0];
  const priority = first?.priority;
  const since = row.blockers.map(task => task.waitingSince).sort()[0] ?? row.thread?.updatedAt;
  const date = since && new Date(since);
  return <span className="decision-meta" data-kind={kind}>
    <span className="decision-kind"><Icon size={15} aria-hidden/>{label}</span>
    {(priority === 'critical' || priority === 'high') &&
      <span className="decision-priority" data-priority={priority}>
        <ArrowUp size={13} strokeWidth={2.5} aria-hidden/>{priority}{detail && ' priority'}
      </span>}
    {row.blockers.length > 1 && <span>{row.blockers.length} tasks</span>}
    {date && Number.isFinite(date.getTime()) && <time dateTime={since} title={fullDate.format(date)}>
      {detail ? (first ? 'Waiting since ' : 'Updated ') + fullDate.format(date) : shortDate.format(date)}
    </time>}
  </span>;
}

interface DecisionListProps {
  queue: InboxDecision[];
  empty: string;
  onSelect: () => void;
  renderDetail: (row: InboxDecision) => ReactNode;
  children: ReactNode;
}

export function InboxDecisionList({ queue, empty, onSelect, renderDetail, children }: DecisionListProps): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>();
  const term = search.trim().toLowerCase();
  const matched = queue.filter(row => matches(row, term));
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
          const catalog = row.title.match(/\s+\[Catalog: ([^\]]+)\]$/);
          const subject = catalog ? row.title.slice(0, catalog.index) : row.title;
          return <article key={row.id} className="decision-item">
            <h2>
              <button type="button" ref={expanded ? current : undefined} className="decision-row"
                aria-expanded={expanded} onFocus={() => { if (expanded) setSelected(row.id); }}
                onClick={() => select(expanded ? null : row.id)}>
                <DecisionMeta row={row}/>
                <span className="decision-subject">{subject}</span>
                <ChevronDown className="decision-caret" size={16} aria-hidden/>
              </button>
            </h2>
            {expanded && <div className="decision-reader" onFocusCapture={() => setSelected(row.id)}>
              <div className="decision-reader-bar">
                <DecisionMeta row={row} detail/>
                <div className="decision-step">
                  <span>{index + 1} of {visible.length}</span>
                  <button type="button" aria-label="Previous decision" disabled={!index}
                    onClick={() => step(visible[index - 1])}><ChevronLeft size={18}/></button>
                  <button type="button" aria-label="Next decision" disabled={index === visible.length - 1}
                    onClick={() => step(visible[index + 1])}><ChevronRight size={18}/></button>
                </div>
              </div>
              <div className="decision-content">
                <div className="decision-title">{subject}</div>
                {catalog && <p className="decision-catalog">Catalog <code>{catalog[1]}</code></p>}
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
