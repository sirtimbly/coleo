import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { InboxActionSource } from '../../../../server/src/workbench/inbox-action-threads';

function OriginalMessage({ source }: { source: InboxActionSource }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const query = useQuery({ queryKey: ['inbox-action-original', source.id], queryFn: () => api.getInboxActionSource(source.id),
    enabled: expanded, retry: false });
  return <details className="py-2" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer break-words text-sm text-accent focus-visible:outline-2 focus-visible:outline-accent">
      {source.subject || 'Untitled message'} <span className="text-muted-foreground">· {source.mailbox}</span>
    </summary>
    {expanded && <div className="mt-2 space-y-2 border border-border bg-surface p-3 text-sm">
      <p className="text-xs text-muted-foreground">{source.from} · {new Date(source.timestamp).toLocaleString()}</p>
      {query.isPending && <p role="status">Loading original…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.data && <p className="max-h-96 overflow-auto whitespace-pre-wrap break-words">{query.data.source.body}</p>}
    </div>}
  </details>;
}

export function InboxActionThreads(): React.JSX.Element {
  const [history, setHistory] = useState(false);
  const query = useQuery({ queryKey: ['inbox-action-threads'], queryFn: async () => {
    const result = await api.getInboxActionThreads();
    if (!Array.isArray(result.threads) || !Array.isArray(result.sources)) throw new Error('Action threads require an updated API server. Raw messages are available above.');
    return result;
  }, retry: false, refetchInterval: 5000 });
  const view = query.data;
  const sources = new Map(view?.sources.map(source => [source.id, source]));
  const active = view?.threads.filter(thread => thread.status === 'open' && thread.sourceIds.some(id => sources.get(id)?.mailbox === 'inbox')) ?? [];
  const threads = history ? view?.threads ?? [] : active;
  const button = 'min-h-8 rounded-md border border-border px-3 py-1 text-sm hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-accent';
  return <section aria-label="Current action threads" className="h-full overflow-auto bg-surface px-4 py-4 sm:px-6">
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-prose">
        <h1 className="text-lg font-semibold">Action threads</h1>
        <p className="mt-1 text-sm text-muted-foreground">Human decisions and interventions, prepared from original messages and current system facts.</p>
        <p className="mt-2 text-xs text-muted-foreground">Updated in the background. Viewing threads never marks messages read or archives them.</p>
      </div>
      <button type="button" className={button} disabled={query.isFetching} onClick={() => void query.refetch()}>Check for updates</button>
    </header>
    {query.isPending && <p role="status" className="py-4 text-sm">Loading prepared threads…</p>}
    {(query.error || view?.error) && <p role="alert" className="mb-4 text-sm text-danger">
      {query.error?.message ?? view?.error} {view?.preparedAt ? 'Showing the last prepared snapshot; it may be out of date.' : 'Switch to Raw messages to read your inbox.'}
    </p>}
    {view && <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3 text-sm">
        <div role="status" aria-live="polite">
          <p>{view.status === 'updating' || view.status === 'pending' ? view.detail : view.preparedAt
            ? `${active.length} open action ${active.length === 1 ? 'thread' : 'threads'}` : 'Action threads are not prepared yet'}</p>
          {view.checkedAt && <p className="mt-1 text-xs text-muted-foreground">Facts and messages checked through {new Date(view.checkedAt).toLocaleString()}{view.status === 'updating' ? ' · Updating this snapshot…' : ''}</p>}
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={history} onChange={event => setHistory(event.target.checked)} />Include thread history</label>
      </div>
      {!threads.length && view.status === 'ready' && <p className="py-6 text-sm">
        {view.needsReview.length ? 'No confirmed action threads. Some original messages still need review below.' : 'No open action threads in this snapshot.'}
      </p>}
      <div className="divide-y divide-border">
        {threads.map(thread => <article key={thread.id} className="py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="break-words text-base font-semibold">{thread.title}</h2>
            <span className="text-xs text-muted-foreground">{thread.review ? 'Needs review' : thread.status === 'open' ? 'Action needed' : thread.status === 'resolved' ? 'Resolved' : 'Informational'}</span>
          </div>
          <p className="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm text-muted-foreground">{thread.context}</p>
          {thread.action && <p className="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm font-medium">{thread.action}</p>}
          <details className="mt-3">
            <summary className="cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-accent">Original messages ({thread.sourceIds.length})</summary>
            <div className="mt-1 divide-y divide-border">{thread.sourceIds.map(id => {
              const source = sources.get(id);
              return source ? <OriginalMessage key={id} source={source} /> : null;
            })}</div>
          </details>
        </article>)}
      </div>
      {view.needsReview.length > 0 && <details className="mt-4 border-t border-border py-4">
        <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent">Originals needing review ({view.needsReview.length})</summary>
        <ul className="mt-3 divide-y divide-border">{view.needsReview.map(item => {
          const source = sources.get(item.sourceId);
          return source ? <li key={item.sourceId} className="py-2"><p className="text-xs text-muted-foreground">{item.reason}</p><OriginalMessage source={source} /></li> : null;
        })}</ul>
      </details>}
    </>}
  </section>;
}
