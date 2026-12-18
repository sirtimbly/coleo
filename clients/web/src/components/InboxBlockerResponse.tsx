import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check } from 'lucide-react';
import { api } from '@/lib';
import { useWorkspaceOpenRoute } from '@/workspace/route-context';
import { blockerExcerpt } from '../../../../server/src/workbench/inbox-decision-queue';
import { InboxApproval } from './InboxApproval';
import { isInvestigationReview } from './inbox-review-copy';
import type { InboxBlocker } from '../../../../server/src/workbench/inbox-action-threads';

export const inboxButton = 'min-h-9 rounded-md border border-border px-3 py-1 text-sm font-medium hover:bg-surface-secondary disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent';
const primary = 'decision-primary inline-flex items-center gap-2 min-h-9 rounded-md bg-accent px-3 py-1 text-sm font-semibold text-accent-foreground disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent';

export function InboxBlockerResponse({ blocker, onSaved, onEditing }: { blocker: InboxBlocker; onEditing: (open: boolean) => void; onSaved: (detail: string) => void }) {
  const openRoute = useWorkspaceOpenRoute();
  const client = useQueryClient();
  const [mode, setMode] = useState<'resume' | 'approve' | 'reject'>();
  const [decision, setDecision] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [queuedVersion, setQueuedVersion] = useState<string>();
  const queued = queuedVersion === blocker.version;
  // Bind the form to the visible revision even while other operators edit the task.
  const [version, setVersion] = useState('');
  const start = (next: typeof mode) => { onEditing(Boolean(next)); setMode(next); setVersion(blocker.version); setError(''); };
  async function submit() {
    if (!mode || busy) return;
    setBusy(true); setError('');
    try {
      if (mode === 'resume') {
        await api.resolveInboxBlocker(blocker.id, version, decision.trim());
        onSaved('Decision recorded. The task is back in the work queue.');
      } else {
        const verb = mode === 'approve' ? 'APPROVE' : 'REJECT';
        await api.sendBrainMessage({ subject: `Review: ${blocker.subject}`, threadId: blocker.id,
          message: `${verb} [${blocker.id}]\n\n${decision.trim()}`, taskReview: { id: blocker.id, version } });
        setQueuedVersion(version);
        onSaved('Response sent. The Brain will update the task after processing it.');
      }
      setMode(undefined); setDecision('');
      await client.invalidateQueries({ queryKey: ['inbox-blockers'] });
      await client.invalidateQueries({ queryKey: ['tasks'] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your decision.');
      void client.invalidateQueries({ queryKey: ['inbox-blockers'] });
    } finally { setBusy(false); }
  }
  const investigation = isInvestigationReview(blocker);
  const planning = blocker.kind === 'planning';
  return <div className="space-y-3">
    {blocker.kind === 'approval' ? <InboxApproval blocker={blocker}/> : <div className="decision-reason">
      <h4>{planning ? 'Planning gate' : 'Blocker'}</h4>
      <p className="readable-copy whitespace-pre-wrap break-words">
        {blockerExcerpt(blocker.reason)}
      </p>
      {blocker.reason.length > 420 && <details className="mt-2 text-sm">
        <summary className="cursor-pointer">Read full blocker</summary>
        <p className="mt-2 whitespace-pre-wrap break-words">{blocker.reason}</p>
      </details>}
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      {!mode && !planning && !queued && (blocker.kind === 'approval' ? <>
        <button className={primary} onClick={() => start('approve')}><Check size={16} aria-hidden/>{investigation ? 'Approve findings' : 'Approve work'}</button>
        <button className={inboxButton} onClick={() => start('reject')}>Request changes</button>
      </> : <button className={primary} onClick={() => start('resume')}>Resolve blocker</button>)}
      <button className="inline-flex min-h-9 items-center gap-1 px-2 text-sm hover:underline" onClick={() => openRoute(planning
        ? { pathname: '/messaging', search: '?item=brain%3Aplanning-gate' }
        : { pathname: '/tasks', search: `?task=${encodeURIComponent(blocker.id)}&view=details` })}>
        {planning ? 'Open planning gate' : 'Open task'}<ArrowUpRight size={15} aria-hidden/>
      </button>
      {queued && <span className="text-sm text-muted-foreground">Response sent</span>}
    </div>
    {mode && <form className="space-y-2" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label className="block text-sm font-medium">
        {mode === 'resume' ? 'What decision allows this task to resume?' : mode === 'reject' ? (investigation ? 'What evidence or follow-up do you need?' : 'Which changes are required?') : 'Approval note (optional)'}
        <textarea className="mt-2 block w-full rounded-md border border-border bg-surface p-2" rows={3} maxLength={8000}
          autoFocus value={decision} onChange={event => setDecision(event.target.value)} required={mode !== 'approve'} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || (mode !== 'approve' && !decision.trim()) || version !== blocker.version} className={primary}>
          {busy ? 'Saving…' : mode === 'resume' ? 'Record decision and resume' : mode === 'approve' ? 'Send approval' : 'Send changes'}
        </button>
        <button type="button" disabled={busy} onClick={() => start(undefined)} className={inboxButton}>Cancel</button>
      </div>
      {version !== blocker.version && <p role="status" className="text-sm">The task changed. Cancel and review its current request.</p>}
    </form>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </div>;
}

/** A semantic match suggests related work. The operator chooses which tasks the answer releases. */
export function SharedBlockerResponse({ blockers, onSaved, onEditing }: { blockers: InboxBlocker[]; onEditing: (open: boolean) => void; onSaved: (message: string) => void }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = blockers.filter(b => checked[b.id] === b.version);
  async function save() {
    if (busy || !answer.trim() || !selected.length) return;
    setBusy(true); setError('');
    const completed: string[] = [];
    try {
      for (const b of selected) {
        await api.resolveInboxBlocker(b.id, b.version, answer.trim());
        completed.push(b.id);
      }
      setOpen(false);
      setChecked({}); setAnswer('');
      onSaved(`Decision recorded. ${completed.length} selected tasks returned to the work queue.`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not record the decision.';
      setError(message);
      onSaved(`${completed.length} of ${selected.length} selected tasks resumed. ${message}`);
      setChecked(current => Object.fromEntries(Object.entries(current).filter(([id]) => !completed.includes(id))));
    } finally {
      await client.invalidateQueries({ queryKey: ['inbox-blockers'] });
      void client.invalidateQueries({ queryKey: ['tasks'] });
      setBusy(false);
    }
  }
  if (!open) return <button className={inboxButton} onClick={() => { onEditing(true); setOpen(true); }}>Apply one decision to several tasks</button>;
  return <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-3 rounded-md border border-border p-3">
    <fieldset disabled={busy} className="space-y-2"><legend className="text-sm font-medium">Which tasks can resume?</legend>
      {blockers.map(b => <label key={b.id} className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={checked[b.id] === b.version} onChange={e => { const version = e.currentTarget.checked ? b.version : '';
          setChecked(current => ({ ...current, [b.id]: version })); }}/>
        {b.subject}</label>)}
    </fieldset>
    <label className="block text-sm">Decision for the selected tasks
      <textarea required maxLength={8000} rows={3} value={answer} onChange={e => setAnswer(e.target.value)}
        className="mt-1 w-full rounded-md border border-border bg-surface p-2"/></label>
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !selected.length || !answer.trim()}>
      {busy ? 'Saving…' : `Resume selected tasks (${selected.length})`}</button>
      <button type="button" className={inboxButton} disabled={busy} onClick={() => { onEditing(false); setOpen(false); }}>Cancel</button></div>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </form>;
}
