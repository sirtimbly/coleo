import { useState } from 'react';
import { Button } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib';
import { PlanTasksDialog } from './PlanTasksDialog';
import type { PlanReviewTask } from '../../../../server/src/shared/plan-task-review';

function TaskList({ title, tasks }: { title: string; tasks: PlanReviewTask[] }) {
  return <details className="border-b border-border pb-2">
    <summary className="cursor-pointer font-medium">{title} ({tasks.length})</summary>
    {tasks.length > 0 && <ul className="mt-2 space-y-1 pl-4">{tasks.map(task => <li key={task.id}>
      {task.subject} <small className="text-muted-foreground">{task.status}</small>
    </li>)}</ul>}
  </details>;
}

export function PlanTaskReviewDialog({ replace, onClose, onChanged }: {
  replace: boolean; onClose: () => void; onChanged: () => void;
}) {
  const preview = useQuery({
    queryKey: ['plan-task-preview'],
    queryFn: ({ signal }) => api.previewPlanTasks(signal),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [addMissing, setAddMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState('');
  const review = preview.data;
  const canApply = review && !preview.isFetching && !preview.error && !problem && !busy
    && (replace ? !review.active.length && (review.deleteCount || review.rebuildCount) : selected.length || addMissing);
  async function apply() {
    if (!canApply || !review) return;
    setBusy(true);
    try {
      const changed = await api.applyPlanTasks({ revision: review.revision, replace, retireIds: selected, addMissing });
      setResult(replace
        ? `Deleted ${changed.deletedCount} tasks and created ${changed.createdCount}. Kept ${changed.preservedCompletedCount} completed tasks.`
        : `Added ${changed.createdCount} tasks and cancelled ${changed.cancelledCount}.`);
      onChanged();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not apply task changes.');
    } finally {
      setBusy(false);
    }
  }
  function refresh() {
    setProblem('');
    setSelected([]);
    setAddMissing(false);
    void preview.refetch();
  }
  return <PlanTasksDialog isOpen busy={busy}
    title={replace ? 'Replace unfinished tasks' : 'Review task changes'}
    description="Based on the accepted project plan and its linked documents."
    onClose={onClose} footer={<>
      <Button variant="secondary" onPress={onClose} isDisabled={busy}>{result || (!replace && !selected.length && !addMissing) ? 'Done' : 'Cancel'}</Button>
      {!result && <Button variant={replace ? 'danger' : 'primary'} isDisabled={!canApply} onPress={apply}>
        {busy ? 'Applying…' : replace ? 'Replace unfinished tasks' : 'Apply selected changes'}
      </Button>}
    </>}>
    {result ? <p role="status">{result}</p> : <>
      {preview.isFetching && <p role="status">Comparing the plan with the task queue…</p>}
      {(problem || preview.error) && <div role="alert">
        <p>{problem || preview.error?.message}</p>
        <button className="mt-2 underline" type="button" onClick={refresh}>Refresh review</button>
      </div>}
      {review && !preview.error && <div className="max-h-[50dvh] space-y-4 overflow-y-auto pr-1">
        {replace ? <>
          <p>Permanently delete <strong>{review.deleteCount}</strong> non-completed tasks, including manual, failed, and cancelled tasks.
            Create <strong>{review.rebuildCount}</strong> from the plan and keep <strong>{review.preserveCount}</strong> completed tasks.</p>
          <p className="text-muted-foreground">The saved plan stays unchanged.</p>
          {review.active.length ? <div role="status"><p>Finish or release active work before replacing tasks.</p>
            <ul>{review.active.map(task => <li key={task.id}>{task.subject} · {task.status}</li>)}</ul></div>
            : <p>No unfinished tasks are active or assigned.</p>}
        </> : <>
          <TaskList title="Added by the Brain" tasks={review.added} />
          <TaskList title="Already matched" tasks={review.matching} />
          <TaskList title="In the plan, missing from the queue" tasks={review.missing} />
          {review.missing.length > 0 && <label className="flex items-center gap-2"><input type="checkbox"
            checked={addMissing} disabled={busy} onChange={e => setAddMissing(e.target.checked)} />Add all {review.missing.length} missing tasks</label>}
          <section>
            <h3 className="font-medium">Not mentioned in this plan ({review.omitted.length})</h3>
            {review.omitted.length > 0 && <>
              <p className="mt-1 text-xs text-muted-foreground">Select only the tasks to cancel. Leave other work unchecked to keep it.</p>
              <ul className="mt-2 divide-y divide-border">{review.omitted.map(task => <li key={task.id}>
                <label className="flex items-baseline gap-2 py-2"><input type="checkbox"
                  disabled={busy || task.active || task.status === 'cancelled'} checked={selected.includes(task.id)}
                  onChange={e => setSelected(e.target.checked ? [...selected, task.id] : selected.filter(id => id !== task.id))} />
                  <span>{task.subject} <small className="text-muted-foreground">{task.source} · {task.status}{task.active ? ' · active' : ''}</small></span>
                </label>
              </li>)}</ul>
            </>}
          </section>
        </>}
      </div>}
    </>}
  </PlanTasksDialog>;
}
