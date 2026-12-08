import { useEffect, useId, useState } from 'react';
import { api } from '@/lib/api';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components';

export function InboxCatchupSettings(): React.JSX.Element {
  const id = useId();
  const [settings, setSettings] = useState<{ inputBytes: number; batchMessages: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const load = async () => {
    setError('');
    try { setSettings((await api.getInboxCatchupSettings()).settings); }
    catch (error) { setError(error instanceof Error ? error.message : 'Unable to load catch-up settings.'); }
  };
  useEffect(() => { void load(); }, []);
  const inputClass = 'mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent';
  const buttonClass = 'rounded-md border border-border px-3 py-2 text-sm hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50';
  return <Card>
    <CardHeader><CardTitle>Catch me up</CardTitle><CardDescription>
      Control batch sizes for Identifying operator threads. Larger batches can reduce model calls.
    </CardDescription></CardHeader>
    <CardContent>
      {settings ? <form className="space-y-4" onSubmit={async event => {
        event.preventDefault(); setBusy(true); setError(''); setSaved(false);
        try { setSettings((await api.updateInboxCatchupSettings(settings)).settings); setSaved(true); }
        catch (error) { setError(error instanceof Error ? error.message : 'Unable to save catch-up settings.'); }
        finally { setBusy(false); }
      }}>
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor={`${id}-bytes`} className="text-sm font-medium">Discovery context budget (UTF-8 bytes)</label>
            <input id={`${id}-bytes`} type="number" required min={100000} max={4000000} step={1}
              aria-describedby={`${id}-help`} className={inputClass} value={settings.inputBytes || ''}
              onChange={event => { setSaved(false); setSettings({ ...settings, inputBytes: Number(event.target.value) }); }} /></div>
          <div><label htmlFor={`${id}-parts`} className="text-sm font-medium">Maximum message parts per batch</label>
            <input id={`${id}-parts`} type="number" required min={1} max={4096} step={1}
              aria-describedby={`${id}-help`} className={inputClass} value={settings.batchMessages || ''}
              onChange={event => { setSaved(false); setSettings({ ...settings, batchMessages: Number(event.target.value) }); }} /></div>
        </fieldset>
        <p id={`${id}-help`} className="max-w-prose text-sm text-muted-foreground">
          Defaults: 100,000 bytes and 64 parts. A batch ends at either limit; long messages have multiple parts.
          Leave room in the model’s context window for instructions and output. API calls allow up to 16,384 output tokens. Codex CLI manages its own output limit.
          Larger batches may be slower or exceed smaller models’ limits. Applies to the next review, without a restart.
        </p>
        <button type="submit" disabled={busy} className={buttonClass}>{busy ? 'Saving…' : 'Save catch-up settings'}</button>
        {saved && <p role="status" className="text-sm">Saved. The next catch-up will use these limits.</p>}
      </form> : !error ? <p role="status">Loading catch-up settings…</p> : null}
      {error && <div className="mt-3 space-y-2"><p role="alert" className="text-sm text-danger">{error}</p>
        {!settings && <button type="button" className={buttonClass} onClick={() => void load()}>Retry loading</button>}</div>}
    </CardContent>
  </Card>;
}
