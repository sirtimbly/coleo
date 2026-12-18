import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Sparkles, X } from 'lucide-react';
import { api, useMessage } from '@/lib';
import { ApiRequestError } from '@/lib/workspace-startup';
import { useWorkbenchProfile } from '@/workbench/profile-context';
import { inboxDecisionQueue } from '../../../../server/src/workbench/inbox-decision-queue';
import { InboxBlockerResponse, SharedBlockerResponse, inboxButton } from './InboxBlockerResponse';
import { InboxDecisionList } from './InboxDecisionList';
import './inbox-decisions.css';
import type { InboxActionSource, InboxActionThread } from '../../../../server/src/workbench/inbox-action-threads';

interface Original extends InboxActionSource {
  body?: string;
}

function OriginalMessage({ source }: { source: Original }): React.JSX.Element {
  const { profileId } = useWorkbenchProfile();
  const [expanded, setExpanded] = useState(false);
  const query = useQuery({ queryKey: ['inbox-action-original', profileId, source.id], queryFn: () => api.getInboxActionSource(source.id),
    enabled: expanded && source.body === undefined, retry: false });
  return <details className="py-2" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer break-words text-sm text-accent focus-visible:outline-2 focus-visible:outline-accent">
      {source.subject || 'Untitled message'} <span className="text-muted-foreground">· {source.mailbox}</span>
    </summary>
    {expanded && <div className="mt-2 space-y-2 border border-border bg-surface p-3 text-sm">
      <p className="text-xs text-muted-foreground">{source.from} · {new Date(source.timestamp).toLocaleString()}</p>
      {source.body === undefined && query.isPending && <p role="status">Loading original…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {(source.body !== undefined || query.data) && <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words">{source.body ?? query.data?.source.body}</p>}
    </div>}
  </details>;
}

// A thread can survive only in archive or sent after the inbox copies move.
async function taskOriginals(threadId: string, signal: AbortSignal): Promise<Original[]> {
  for (const mailbox of ['inbox', 'archive', 'sent'] as const) {
    try {
      const { thread, messages } = await api.getMailThread(threadId, mailbox, signal);
      if (thread.id !== threadId) continue;
      const nodes = new Map(thread.hierarchy.nodes.map(node => [node.id, node.data]));
      return messages.filter(message => !message.catchupId).map(message => ({
        ...message, mailbox: nodes.get(message.id)?.mailbox ?? mailbox, unread: nodes.get(message.id)?.unread ?? false,
      })).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    } catch (error) {
      if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
    }
  }
  return [];
}

function EvidenceList({ sources = [], taskId }: { sources?: InboxActionSource[]; taskId?: string }) {
  const { profileId } = useWorkbenchProfile();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(5);
  const evidence = useQuery({
    queryKey: ['inbox-blocker-originals', profileId, taskId],
    queryFn: ({ signal }) => taskOriginals(taskId!, signal),
    enabled: open && Boolean(taskId),
    retry: false,
  });
  const originals = evidence.data ?? sources;
  return <details className="decision-evidence" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm">Original messages{(!taskId || evidence.data) && ` (${originals.length})`}</summary>
    {open && taskId && evidence.isPending && <p role="status" className="py-2 text-sm">Loading task messages…</p>}
    {open && evidence.error && <p role="alert" className="py-2 text-sm">{evidence.error.message}</p>}
    {open && evidence.data && !originals.length && <p className="py-2 text-sm">No original messages in this task conversation.</p>}
    {open && <>{originals.slice(0, limit).map(source => <OriginalMessage key={source.id} source={source}/>)}
      {limit < originals.length && <button className={inboxButton} onClick={() => setLimit(limit + 10)}>Show more originals</button>}</>}
  </details>;
}

function ReplyToSource({ id }: { id: string }) {
  const { openReply } = useMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function reply() {
    setBusy(true); setError('');
    try {
      const { source } = await api.getInboxActionSource(id);
      openReply({ messageId: source.messageId, threadId: source.threadId, subject: source.subject, from: source.from, body: source.body });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not open reply.'); }
    finally { setBusy(false); }
  }
  return <div><button disabled={busy} className={inboxButton} onClick={() => void reply()}>{busy ? 'Opening…' : 'Reply to request'}</button>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}</div>;
}

export function InboxActionThreads(): React.JSX.Element {
  const { profileId } = useWorkbenchProfile();
  const [history, setHistory] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [editingThreads, setEditingThreads] = useState<InboxActionThread[]>();
  const gates = useQuery({ queryKey: ['inbox-blockers', profileId], queryFn: () => api.getInboxBlockers(), retry: false, refetchInterval: 5000 });
  const query = useQuery({ queryKey: ['inbox-action-threads', profileId], queryFn: async () => {
    const result = await api.getInboxActionThreads();
    if (!Array.isArray(result.threads) || !Array.isArray(result.sources)) throw new Error('Action threads require an updated API server.');
    return result;
  }, retry: false, refetchInterval: 5000 });
  const analysis = useMutation({
    mutationFn: () => api.analyzeInboxActionThreads(),
    retry: false,
    onSuccess: async () => { await query.refetch(); },
  });
  const view = query.data;
  const sources = new Map(view?.sources.map(source => [source.id, source]));
  const active = view?.threads.filter(thread => thread.status === 'open' && thread.sourceIds.some(id => sources.get(id)?.mailbox === 'inbox')) ?? [];
  const runtime = active.filter(thread => thread.kind === 'coleo_runtime');
  const queue = inboxDecisionQueue(gates.data?.blockers ?? [], (editingThreads ?? active).filter(thread => thread.kind !== 'coleo_runtime'));
  const edit = (open: boolean) => setEditingThreads(open ? active : undefined);
  const saved = (message: string) => { setReceipt(message); setEditingThreads(undefined); };
  const past = history ? view?.threads.filter(thread => !active.includes(thread)) ?? [] : [];
  const mailError = analysis.error?.message ?? query.error?.message ?? view?.error;
  const checking = query.isPending || view?.status === 'updating' || view?.status === 'pending';
  const empty = gates.isPending ? 'Checking for blockers…' : gates.error ? 'Current blockers unavailable.'
    : checking ? 'Checking for decisions in mail…' : mailError ? 'No current task blockers.'
    : 'No project decisions waiting on you.';
  return <section aria-label="Current action threads" className="decision-inbox">
    <header className="decision-header">
      <div className="decision-heading">
        <h1>Decision inbox</h1>
        <span>{gates.isPending && !queue.length ? 'Checking for blockers…'
          : `${queue.length} ${queue.length === 1 ? 'item' : 'items'} waiting on you`}</span>
      </div>
      <div className="decision-analysis">
        {mailError ? <details role="alert">
          <summary><AlertTriangle size={15} aria-hidden/>Mail analysis failed</summary>
          <div>{mailError} {view?.preparedAt
            ? 'Showing the last prepared snapshot. It may be out of date.'
            : 'You can still review tasks or open Raw messages.'}</div>
        </details> : checking ? <span role="status">{view?.detail ?? 'Checking for decisions in mail…'}</span>
          : view?.preparedAt && <span>Mail analyzed {new Date(view.preparedAt).toLocaleDateString()}</span>}
        <button className={inboxButton} disabled={!view || analysis.isPending || view.status === 'updating'}
          onClick={() => analysis.mutate()}><Sparkles size={15} aria-hidden/>Analyze mail with AI</button>
      </div>
    </header>
    {receipt && <div role="status" className="decision-notice">
      {receipt}<button aria-label="Dismiss confirmation" onClick={() => setReceipt('')}><X size={16}/></button>
    </div>}
    {gates.error && <p role="alert" className="decision-notice text-danger">
      Could not check current blockers. {gates.error.message}
    </p>}
    <InboxDecisionList queue={queue} sources={sources} empty={empty} onSelect={() => edit(false)}
      renderDetail={row => {
          const first = row.blockers[0];
          const ordered = row.thread?.sourceIds.map(id => sources.get(id)).filter((s): s is InboxActionSource => Boolean(s))
            .sort((a,b) => Number(b.id === row.thread?.replySourceId) - Number(a.id === row.thread?.replySourceId) || b.timestamp.localeCompare(a.timestamp)) ?? [];
          return <div className="space-y-4">
              {row.thread?.action && <p className="text-sm font-medium">{row.thread.action}</p>}
              {row.blockers.length > 1 && <SharedBlockerResponse blockers={row.blockers} onEditing={edit} onSaved={saved}/>}
              {row.blockers.map(gate => row.blockers.length > 1
                ? <details className="rounded border border-border p-2" key={gate.id}><summary className="cursor-pointer text-sm font-medium">{gate.subject}</summary>
                    <div className="mt-2"><InboxBlockerResponse blocker={gate} onEditing={edit} onSaved={saved}/>{!ordered.length && <EvidenceList taskId={gate.mailThreadId || gate.id}/>}</div></details>
                : <InboxBlockerResponse key={gate.id} blocker={gate} onEditing={edit} onSaved={saved}/>)}
              {!row.blockers.length && row.thread?.replySourceId && <ReplyToSource id={row.thread.replySourceId} />}
              {row.thread?.context && <details><summary className="cursor-pointer text-sm">Why this needs attention</summary>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{row.thread.context}</p></details>}
              {ordered.length > 0 && <EvidenceList sources={ordered}/>}
              {!ordered.length && row.blockers.length === 1 && first?.kind !== 'planning' && <EvidenceList taskId={first?.mailThreadId || first?.id}/>}
          </div>;
      }}>
      <div className="decision-extras">
      {view && view.needsReview.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">Requests needing clarification ({view.needsReview.length})</summary>
        {view.needsReview.map(item => { const source = sources.get(item.sourceId); return source && <div key={source.id} className="border-b border-border py-2">
          <OriginalMessage source={source}/><p className="mb-2 text-xs text-muted-foreground">{item.reason}</p><ReplyToSource id={source.id}/></div>; })}</details>}
      {runtime.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">Coleo runtime reports ({runtime.length})</summary>
        {runtime.map(thread => <details key={thread.id} className="mt-2 border-l border-border pl-3 text-sm">
          <summary className="cursor-pointer">{thread.title}</summary>
          <p className="py-2">{thread.context}</p>
          {thread.action && <p className="mb-2">{thread.action}</p>}
          <EvidenceList sources={thread.sourceIds.map(id => sources.get(id)).filter((s): s is InboxActionSource => Boolean(s))}/>
        </details>)}</details>}
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)}/>Include thread history</label>
      {past.map(thread => <details key={thread.id} className="border-t border-border py-2 text-sm"><summary className="cursor-pointer">{thread.title} · <span>{thread.status === 'resolved' ? 'Resolved' : thread.status === 'open' ? 'Archived' : 'Informational'}</span></summary>
        <p className="py-2">{thread.context}</p>{thread.sourceIds.map(id => { const s = sources.get(id); return s && <OriginalMessage key={id} source={s}/>; })}</details>)}
      </div>
    </InboxDecisionList>
  </section>;
}
