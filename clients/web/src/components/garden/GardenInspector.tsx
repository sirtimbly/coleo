import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components';
import { useWorkspaceOpenRoute } from '@/workspace/route-context';
import type {
  GardenScene,
  GardenSceneAnchor,
  GardenSceneArm,
  GardenSceneBrain,
  GardenSceneBubble,
  GardenSceneBug,
  GardenSceneTask,
} from '@/lib/api';

import type { GardenSelection } from './types';

interface GardenInspectorProps {
  scene: GardenScene;
  selection: GardenSelection | null;
  onSelect: (selection: GardenSelection) => void;
}

function WorkLink({ kind, id, children }: { kind: 'task' | 'bug'; id: string; children: ReactNode }) {
  const openRoute = useWorkspaceOpenRoute();
  const pathname = kind === 'task' ? '/tasks' : '/bugs';
  const search = `?${kind}=${encodeURIComponent(id)}&view=details`;
  return (
    <a
      href={pathname + search}
      className="font-medium text-cyan-200 underline decoration-cyan-300/40 underline-offset-4 hover:text-white"
      onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openRoute({ pathname, search }, 'split');
      }}
    >
      {children} <ArrowUpRight aria-hidden="true" className="inline size-3.5" />
    </a>
  );
}

function InspectorNavigation({ scene, selection, onSelect }: GardenInspectorProps) {
  if (!selection || selection.kind === 'brain') return null;
  const { kind, id } = selection;
  const items = {
    task: scene.tasks,
    bug: scene.bugs,
    arm: scene.arms,
    anchor: scene.anchors,
    bubble: scene.bubbles,
  }[kind];
  const index = items.findIndex((item) => item.id === id);
  if (index < 0 || items.length < 2) return null;
  const step = (delta: number) => onSelect({ kind, id: items[(index + delta + items.length) % items.length].id });
  const button = 'inline-flex items-center gap-1 rounded-md px-2 py-2 text-cyan-100 hover:bg-cyan-100/10';
  return (
    <nav aria-label={`Browse ${kind}s`} className="-mx-2 flex items-center justify-between text-sm">
      <button type="button" className={button} onClick={() => step(-1)}>
        <ChevronLeft aria-hidden="true" className="size-4" /> Previous
      </button>
      <span className="text-xs tabular-nums text-cyan-100/75">
        {index + 1} of {items.length}
      </span>
      <button type="button" className={button} onClick={() => step(1)}>
        Next <ChevronRight aria-hidden="true" className="size-4" />
      </button>
    </nav>
  );
}

function formatTimestamp(timestamp: string | null | undefined): string {
  if (!timestamp) return 'Unknown';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString();
}

function renderKeyValue(label: string, value: ReactNode) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <span className="shrink-0 text-slate-300">{label}</span>
      <span className="min-w-0 text-right text-slate-50 [overflow-wrap:anywhere]">{value ?? 'Unknown'}</span>
    </div>
  );
}

function truncateLabel(value: string, maxLength = 72): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function resolveSelection(
  scene: GardenScene,
  selection: GardenSelection,
): { title: string; subtitle: string; body: ReactNode } | null {
  switch (selection.kind) {
    case 'brain': {
      const brain: GardenSceneBrain = scene.brain;
      return {
        title: brain.label,
        subtitle: 'Coordinator nucleus',
        body: (
          <div className="space-y-2">
            {renderKeyValue('Status', brain.status)}
            {renderKeyValue('Poll interval', `${Math.round(brain.pollIntervalMs / 1000)}s`)}
            {renderKeyValue('Pending tasks', brain.pendingTasks)}
            {renderKeyValue('Completed today', brain.completedToday)}
            {renderKeyValue('Completed total', brain.completedTaskCount)}
            {renderKeyValue('Last poll', formatTimestamp(brain.lastPollAt))}
          </div>
        ),
      };
    }
    case 'anchor': {
      const anchor: GardenSceneAnchor | undefined = scene.anchors.find((item) => item.id === selection.id);
      if (!anchor) return null;
      return {
        title: anchor.label,
        subtitle: `${anchor.kind} anchor`,
        body: (
          <div className="space-y-2">
            {renderKeyValue('Attached items', anchor.itemCount)}
            {renderKeyValue(
              'Position',
              `${anchor.position.x.toFixed(1)}, ${anchor.position.y.toFixed(1)}, ${anchor.position.z.toFixed(1)}`,
            )}
          </div>
        ),
      };
    }
    case 'arm': {
      const arm: GardenSceneArm | undefined = scene.arms.find((item) => item.id === selection.id);
      if (!arm) return null;
      const currentTask =
        arm.currentTaskSubject ?? scene.tasks.find((task) => task.id === arm.currentTaskId)?.label ?? arm.currentTaskId;
      const currentBug =
        arm.currentBugTitle ?? scene.bugs.find((bug) => bug.id === arm.currentBugId)?.label ?? arm.currentBugId;
      return {
        title: arm.label,
        subtitle: 'Arm',
        body: (
          <div className="space-y-2">
            {renderKeyValue(
              'Current task',
              arm.currentTaskId ? (
                <WorkLink kind="task" id={arm.currentTaskId}>
                  {truncateLabel(currentTask || arm.currentTaskId)}
                </WorkLink>
              ) : (
                currentTask || 'Unassigned'
              ),
            )}
            {renderKeyValue(
              'Current bug',
              arm.currentBugId ? (
                <WorkLink kind="bug" id={arm.currentBugId}>
                  {truncateLabel(currentBug || arm.currentBugId)}
                </WorkLink>
              ) : (
                currentBug || 'None'
              ),
            )}
            {renderKeyValue('Last activity', formatTimestamp(arm.lastActivityAt))}
          </div>
        ),
      };
    }
    case 'task': {
      const task: GardenSceneTask | undefined = scene.tasks.find((item) => item.id === selection.id);
      if (!task) return null;
      return {
        title: task.label,
        subtitle: 'Task gem',
        body: (
          <div className="space-y-2">
            {renderKeyValue('Status', task.status)}
            {renderKeyValue('Priority', task.priority)}
            {renderKeyValue('Domain', task.domain)}
            {renderKeyValue('Classification', task.classification)}
            {renderKeyValue('Phase', task.phase)}
            {renderKeyValue('Assigned arm', task.assignedTo)}
            {renderKeyValue('Progress', task.progress == null ? 'Unknown' : `${task.progress}%`)}
            {renderKeyValue('Updated', formatTimestamp(task.updatedAt))}
          </div>
        ),
      };
    }
    case 'bug': {
      const bug: GardenSceneBug | undefined = scene.bugs.find((item) => item.id === selection.id);
      if (!bug) return null;
      return {
        title: bug.label,
        subtitle: 'Bug crab',
        body: (
          <div className="space-y-2">
            {renderKeyValue('Status', bug.status)}
            {renderKeyValue('Priority', bug.priority)}
            {renderKeyValue('Assignee arm', bug.assigneeArmId)}
            {renderKeyValue(
              'Source task',
              bug.sourceTaskId && (
                <WorkLink kind="task" id={bug.sourceTaskId}>
                  {bug.sourceTaskId}
                </WorkLink>
              ),
            )}
          </div>
        ),
      };
    }
    case 'bubble': {
      const bubble: GardenSceneBubble | undefined = scene.bubbles.find((item) => item.id === selection.id);
      if (!bubble) return null;
      return {
        title: bubble.label,
        subtitle: bubble.kind === 'proposal' ? 'Proposal jellyfish' : `${bubble.kind} bubble`,
        body: (
          <div className="space-y-2">
            {renderKeyValue('Status', bubble.status)}
            {renderKeyValue('Severity', bubble.severity)}
            {renderKeyValue('Phase', bubble.phase)}
            {renderKeyValue(
              'Task',
              bubble.taskId && (
                <WorkLink kind="task" id={bubble.taskId}>
                  {bubble.taskId}
                </WorkLink>
              ),
            )}
            {renderKeyValue('Source arm', bubble.sourceArmId)}
          </div>
        ),
      };
    }
    default:
      return null;
  }
}

export function GardenInspector({ scene, selection, onSelect }: GardenInspectorProps) {
  const resolved = selection ? resolveSelection(scene, selection) : null;

  return (
    <Card className="max-h-[calc(72vh-88px)] overflow-y-auto border-cyan-400/15 bg-slate-950/75 backdrop-blur">
      <CardHeader className="mb-3">
        <CardTitle className="text-cyan-50">Inspector</CardTitle>
        <InspectorNavigation scene={scene} selection={selection} onSelect={onSelect} />
      </CardHeader>

      <CardContent>
        {!resolved ? (
          <CardDescription className="text-slate-300">
            Select an object in the Garden to see its details.
          </CardDescription>
        ) : (
          <div className="space-y-4">
            <div aria-live="polite" className="[overflow-wrap:anywhere]">
              <div className="text-lg font-semibold text-slate-50">{resolved.title}</div>
              <div className="text-sm text-cyan-200/80">{resolved.subtitle}</div>
              {(selection?.kind === 'task' || selection?.kind === 'bug') && (
                <div className="mt-2 text-sm">
                  <WorkLink kind={selection.kind} id={selection.id}>
                    Open {selection.kind}
                  </WorkLink>
                </div>
              )}
            </div>
            {resolved.body}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
