import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { api } from '@/lib';
import { ApiRequestError } from '@/lib/workspace-startup';
import { PlanTasksDialog } from './PlanTasksDialog';

export function SavedPlanDialog({ id, queueError, onClose, onReviewTasks }: {
  id?: string;
  queueError?: string;
  onClose: (issue?: string) => void;
  onReviewTasks: () => void;
}) {
  const review = useQuery({
    queryKey: ['saved-plan-evaluation', id],
    enabled: Boolean(id),
    queryFn: ({ signal }) => api.getSavedPlanEvaluation(id!, AbortSignal.any([signal, AbortSignal.timeout(10000)])),
    refetchInterval: ({ state }) => state.data?.status === 'completed' || state.data?.status === 'failed' ? false : 1000,
    // The publish acknowledgement can arrive just before the API projects the command.
    retry: (attempt, error) => attempt < 3 && error instanceof ApiRequestError && error.status === 404,
    retryDelay: 500,
  });
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLongWait(true), 15000);
    return () => window.clearTimeout(timer);
  }, []);
  const status = review.data?.status;
  const approved = status === 'completed';
  const problem = queueError || review.error?.message || review.data?.error;
  const busy = !problem && !approved && status !== 'failed';
  const processing = status === 'processing';
  const title = approved ? 'Plan ready'
    : status === 'failed' && problem?.startsWith('Plan validation failed:') ? 'Planning needs changes'
    : status === 'failed' ? 'Plan not cleared'
    : problem ? 'Review unavailable'
    : processing ? 'Brain is evaluating your changes' : 'Waiting for the Brain';
  const detail = problem || (approved ? 'The Brain accepted this plan. Tasks from a previous goal may still be queued.'
    : processing ? 'Checking the saved plan and its linked documents for blockers.'
    : 'Your changes are saved. The evaluation is queued for the Brain.');
  return (
    <PlanTasksDialog isOpen busy={busy && !longWait} title={title} description=".project/plan.md · Saved revision"
      onClose={() => onClose(problem || undefined)} footer={<>
        <button type="button" className="rounded-md px-3 py-2 text-sm font-medium hover:bg-surface-secondary disabled:opacity-50"
          disabled={busy && !longWait} onClick={() => onClose(problem || undefined)}>{approved ? 'Done' : 'Return to editor'}</button>
        {approved && <button type="button" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-foreground"
          onClick={onReviewTasks}>Review task changes</button>}
      </>}>
      <div role="status" aria-live="polite" className="flex items-start gap-3">
        {busy && <LoaderCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-accent" />}
        <p className="whitespace-pre-line break-words">{detail}</p>
      </div>
      {busy && longWait && <p className="text-xs text-muted-foreground">
        {processing ? 'The review is still in progress.' : 'The Brain has not picked up this request yet. If it is stopped, start it from Brain.'}
        {' '}You can return to the editor and reopen this review.
      </p>}
    </PlanTasksDialog>
  );
}
