import { useEffect, useState } from 'react';
import { Button } from '@heroui/react';
import { PlanTasksDialog } from './PlanTasksDialog';
import './prepare-tasks-modal.css';

interface DraftProps {
  hasContent: boolean;
  running: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (goal?: string) => void;
  onOpenInstructions: (template: 'system' | 'user' | 'new-goal') => void;
}

export function PrepareTasksModal({ hasContent, running, error, onClose, onConfirm, onOpenInstructions }: DraftProps) {
  const [newGoal, setNewGoal] = useState(!hasContent);
  const [goal, setGoal] = useState('');
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return (
    <PlanTasksDialog isOpen busy={running} title={running ? 'Drafting plan' : 'Re-draft Plan'}
      description="Review the draft in your editor before saving it." onClose={onClose}
      footer={<>
        <Button variant="secondary" isDisabled={running} onPress={onClose}>Cancel</Button>
        <Button variant="primary" isDisabled={running || (newGoal && !goal.trim())}
          onPress={() => { setElapsed(0); onConfirm(newGoal ? goal.trim() : undefined); }}>
          {running ? 'Drafting…' : 'Create draft'}
        </Button>
      </>}>
      <label className="block space-y-1">
        <span className="font-medium">What should change?</span>
        <select disabled={running} value={newGoal ? 'new' : 'current'} onChange={e => setNewGoal(e.target.value === 'new')}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2">
          <option value="current" disabled={!hasContent}>Refine this plan</option>
          <option value="new">Start from a new goal</option>
        </select>
      </label>
      {newGoal ? <>
        <label className="block space-y-1">
          <span className="font-medium">Current goal</span>
          <textarea rows={4} maxLength={4000} disabled={running} value={goal} onChange={e => setGoal(e.target.value)}
            className="block w-full rounded-md border border-border bg-surface px-3 py-2"
            placeholder="Describe the outcome you want and anything to keep or drop." />
        </label>
        <p>Your goal takes priority. Previous milestones and workspace files provide background.</p>
      </> : <p>Use the current editor text to fill gaps and put deliverables in dependency order.</p>}
      <p className="text-xs text-muted-foreground">The draft replaces your editor text. Your saved plan and task queue stay unchanged.</p>
      {running ? <div className="space-y-2">
        <p role="status">Drafting can take several minutes. <span aria-label="Elapsed time">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} elapsed</span></p>
        <div role="progressbar" aria-label="Drafting plan" className="h-1 overflow-hidden bg-accent/15">
          <div className="prepare-tasks-activity h-full w-1/3 bg-accent" />
        </div>
      </div> : <div className="flex gap-3 text-xs text-accent">
        <button type="button" className="underline" onClick={() => onOpenInstructions(newGoal ? 'new-goal' : 'system')}>Draft instructions</button>
        {!newGoal && <button type="button" className="underline" onClick={() => onOpenInstructions('user')}>Request template</button>}
      </div>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </PlanTasksDialog>
  );
}
