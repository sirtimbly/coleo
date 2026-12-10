/**
 * Brain lifecycle and inference configuration projection.
 *
 * Operational activity lives in the unified Inbox; this page links directly
 * to that live, searchable Brain facet instead of maintaining a second feed.
 */
import { useEffect, useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Edit2, ExternalLink, Inbox, Play, RefreshCw, Save, Square, X } from 'lucide-react';
import { api } from '@/lib';
import { brainKeys } from '@/lib/queryKeys';
import { BrainResponsibilities } from './BrainResponsibilities';
import { BrainSwarmControls } from './BrainSwarmControls';
import type { BrainConfigResponse, BrainModel } from '@/lib';
import { Button } from '@heroui/react';
import { DenseRowSkeleton } from '@/components';
import { NavigationButton } from '@/design-system/navigation-button';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useWorkspaceOpenRoute } from '@/workspace/route-context';
import {
  WorkbenchEmptyState,
  WorkbenchHeader,
  WorkbenchStatusDot,
  WorkbenchSurface,
} from '@/design-system/WorkbenchSurface';

type BrainStatus = Awaited<ReturnType<typeof api.getBrainStatus>>['brain'];

type Navigate = (pathname: string, search?: string) => void;

const formatUptime = (seconds: number | null | undefined) => {
  if (seconds === null || seconds === undefined) return '-';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
};

const formatPollInterval = (ms: number) => {
  if (ms >= 60000) return `${ms / 60000} min`;
  if (ms >= 1000) return `${ms / 1000}s`;
  return `${ms}ms`;
};

const statusTone = (brainStatus: string): 'neutral' | 'success' | 'warning' => {
  if (brainStatus === 'running') return 'success';
  if (brainStatus === 'paused') return 'warning';
  return 'neutral';
};

function EditToggle({ isEditing, onToggle }: { isEditing: boolean; onToggle: () => void }) {
  if (isEditing) return null;
  return (
    <Button variant="ghost" size="sm" onPress={onToggle}>
      <Edit2 className="h-3.5 w-3.5" /> Edit
    </Button>
  );
}

function ModelAccessAlert({ modelAccess }: { modelAccess: BrainStatus['modelAccess'] }) {
  if (modelAccess.status !== 'blocked') return null;

  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        <div>
          <p className="font-medium text-danger">Plan evaluation is blocked</p>
          <p className="mt-1 text-sm text-foreground">
            {modelAccess.message || 'The Brain model API is unavailable.'}
          </p>
          {modelAccess.checkedAt ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Detected {new Date(modelAccess.checkedAt).toLocaleString()}
            </p>
          ) : null}
        </div>
      </div>
      {modelAccess.actionUrl ? (
        <a
          data-navigation-control
          href={modelAccess.actionUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-danger/30 bg-surface px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger/10"
        >
          {modelAccess.actionLabel || 'Resolve billing'}
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      ) : null}
    </div>
  );
}

function PlanningGateAlert({ status, onNavigate }: { status: BrainStatus; onNavigate: Navigate }) {
  const { plan } = status;
  if (plan.status !== 'blocked') return null;
  const blocked = [
    plan.blockedArmCount ? `${plan.blockedArmCount} Arm${plan.blockedArmCount === 1 ? '' : 's'}` : null,
    plan.blockedTaskCount ? `${plan.blockedTaskCount} task${plan.blockedTaskCount === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' and ');

  return (
    <div role="alert" className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <div>
          <p className="font-medium text-warning">Project plan needs attention</p>
          <p className="mt-1 text-sm text-foreground">{plan.detail}</p>
          {plan.nextStep ? <p className="mt-2 text-sm font-medium text-foreground">{plan.nextStep}</p> : null}
          <p className="mt-2 text-sm text-foreground">{status.status !== 'running'
            ? 'Start or resume the Brain to check saved changes.'
            : plan.autoDiscover === false
              ? 'Automatic discovery is off. Use Save & check in the plan editor to request a review.'
              : 'Use Save & check in the plan editor. Changes made outside the editor are checked on the next poll.'}
          </p>
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            {plan.planSavedAt && <p>Checked copy of .project/plan.md: saved {new Date(plan.planSavedAt).toLocaleString()}</p>}
            {plan.evaluatedAt && <p>Evaluation started: {new Date(plan.evaluatedAt).toLocaleString()}</p>}
            <p>Last gate check: {plan.checkedAt ? new Date(plan.checkedAt).toLocaleString() : 'Not reported'}
              {plan.reused && ' · Plan content unchanged; the Brain kept the previous result.'}</p>
          </div>
          {blocked ? <p className="mt-1 text-xs text-muted-foreground">{blocked} waiting for recovery.</p> : null}
        </div>
      </div>
      <NavigationButton size="sm" onPress={() => onNavigate('/setup', '?file=.project%2Fplan.md')}>
        Review plan
      </NavigationButton>
    </div>
  );
}

function BrainStatusSection({
  status,
  isLoading,
  actionLoading,
  onStart,
  onStop,
  onNavigate,
}: {
  status: BrainStatus | null;
  isLoading: boolean;
  actionLoading: string | null;
  onStart: () => void;
  onStop: () => void;
  onNavigate: Navigate;
}) {
  const workBlocked = status?.modelAccess?.status === 'blocked' || status?.plan?.status === 'blocked';
  const metrics = [
    { label: 'Active Arms', value: status?.activeArmsCount, route: '/arms' },
    { label: 'Pending tasks', value: status?.pendingTasksCount, route: '/tasks' },
    { label: 'Completed today', value: status?.completedToday },
  ];

  return (
    <section aria-labelledby="brain-lifecycle" className="rounded-lg bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <WorkbenchStatusDot tone={workBlocked ? 'warning' : statusTone(status?.status ?? '')} />
          <h2 id="brain-lifecycle" className="text-sm font-semibold capitalize">
            {isLoading ? 'Loading…' : workBlocked ? 'Work blocked' : status?.status ?? 'Not reported'}
          </h2>
        </div>
        {status?.status === 'running' ? (
          <Button variant="secondary" size="sm" onPress={onStop} isDisabled={!!actionLoading}>
            <Square className="h-3.5 w-3.5" />
            {actionLoading === 'stop' ? 'Stopping…' : 'Stop Brain'}
          </Button>
        ) : (
          <Button variant="primary" size="sm" onPress={onStart} isDisabled={isLoading || !status || !!actionLoading}>
            <Play className="h-3.5 w-3.5" />
            {actionLoading === 'start' ? 'Starting…' : status?.status === 'paused' ? 'Resume Brain' : 'Start Brain'}
          </Button>
        )}
      </div>
      {isLoading ? <DenseRowSkeleton /> : (
        <>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-5 gap-y-4">
            {metrics.map(({ label, value, route }) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">
                  {route ? (
                    <button type="button" onClick={() => onNavigate(route)} className="rounded hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-4">
                      {label}
                    </button>
                  ) : label}
                </dt>
                <dd className="text-2xl font-medium tabular-nums">{value ?? '—'}</dd>
              </div>
            ))}
          </dl>
          {status?.plan?.status !== 'blocked' ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground break-words">
                {status?.plan?.detail || (status?.plan?.status === 'healthy' ? 'Project plan ready' : status?.plan?.status === 'pending' ? 'Project plan not ready' : 'Plan status unavailable')}
              </p>
              <NavigationButton size="sm" onPress={() => onNavigate('/setup', '?file=.project%2Fplan.md')}>
                Edit plan
              </NavigationButton>
            </div>
          ) : null}
          {status?.plan?.status !== 'blocked' && status?.plan?.nextStep ? (
            <p className="mt-2 text-sm break-words">{status.plan.nextStep}</p>
          ) : null}
          <details className="mt-3">
            <summary className="cursor-pointer py-2 text-sm">Runtime</summary>
            <dl className="space-y-2 py-2 pl-4 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Uptime</dt>
                <dd className="tabular-nums">{formatUptime(status?.uptime)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Last poll</dt>
                <dd>{status?.lastPollAt ? new Date(status.lastPollAt).toLocaleString() : 'Not reported'}</dd>
              </div>
            </dl>
          </details>
        </>
      )}
    </section>
  );
}

function BrainConfigSection({
  config,
  models,
  modelsError,
  onUpdate,
}: {
  config: BrainConfigResponse | null;
  models: BrainModel[];
  modelsError: string | null;
  onUpdate: () => Promise<void>;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [pollIntervalMs, setPollIntervalMs] = useState(config?.pollIntervalMs || 30000);
  const [maxArms, setMaxArms] = useState(config?.maxArms || 8);
  const [provider, setProvider] = useState(config?.provider || 'openai');
  const [model, setModel] = useState(config?.model || 'gpt-5.6-luna');
  const [modelProvider, setModelProvider] = useState(config?.modelProvider ?? 'api');
  const modelOptions = models.some((option) => option.id === model)
    ? models
    : [{ id: model, name: model }, ...models];

  useEffect(() => {
    if (!isEditing) {
      setPollIntervalMs(config?.pollIntervalMs || 30000);
      setMaxArms(config?.maxArms || 8);
      setProvider(config?.provider || 'openai');
      setModelProvider(config?.modelProvider ?? 'api');
      setModel(config?.model || 'gpt-5.6-luna');
    }
  }, [config, isEditing]);

  const handleSave = async () => {
    try {
      await api.updateBrainConfig({
        pollIntervalMs,
        maxArms,
        provider,
        model,
        ...(!config?.providerOverride && { modelProvider }),
      });
      await onUpdate();
      setIsEditing(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save');
    }
  };

  return (
    <section aria-labelledby="brain-configuration" className="rounded-lg bg-surface-secondary/40 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 id="brain-configuration" className="text-sm font-semibold">Configuration</h2>
        {config ? <EditToggle isEditing={isEditing} onToggle={() => setIsEditing(true)} /> : null}
      </div>
      {!config ? <DenseRowSkeleton /> : isEditing ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="brainModelProvider" className="text-sm text-muted-foreground block mb-1">Brain model provider</label>
              <select id="brainModelProvider" value={modelProvider} disabled={Boolean(config.providerOverride)}
                aria-describedby="brainModelProviderHelp" className="w-full px-3 py-2 bg-secondary border border-border rounded-md"
                onChange={event => setModelProvider(event.target.value === 'codex-cli' ? 'codex-cli' : 'api')}>
                <option value="api">Brain API key (metered)</option>
                <option value="codex-cli">Local Codex CLI (ChatGPT subscription)</option>
              </select>
              <p id="brainModelProviderHelp" className="mt-1 text-xs text-muted-foreground">
                Used for Prepare plan, task preparation, inbox analysis, and background Brain work.
                {config.providerOverride && ` Set by ${config.providerOverride} on the server.`}
              </p>
            </div>
            {modelProvider === 'api' && <>
              <div>
                <label htmlFor="brainProvider" className="text-sm text-muted-foreground block mb-1">Provider</label>
                <select
                  id="brainProvider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="w-full px-3 py-2 bg-secondary border border-border rounded-md"
                >
                  <option value="openai">OpenAI</option>
                  <option value="coming-soon" disabled>More coming soon</option>
                </select>
              </div>
              <div>
                <label htmlFor="brainModel" className="text-sm text-muted-foreground block mb-1">Model</label>
                <select
                  id="brainModel"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full px-3 py-2 bg-secondary border border-border rounded-md"
                >
                  {modelOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </select>
                {modelsError && <p className="mt-1 text-xs text-warning">{modelsError}</p>}
              </div>
            </>}
            <div>
              <label htmlFor="pollInterval" className="text-sm text-muted-foreground block mb-1">Poll Interval (ms)</label>
              <input
                id="pollInterval"
                type="number"
                value={pollIntervalMs}
                onChange={(e) => setPollIntervalMs(parseInt(e.target.value) || 30000)}
                className="w-full px-3 py-2 bg-secondary border border-border rounded-md"
              />
            </div>
            <div>
              <label htmlFor="maxArms" className="text-sm text-muted-foreground block mb-1">Max Arms</label>
              <input
                id="maxArms"
                type="number"
                value={maxArms}
                onChange={(e) => setMaxArms(parseInt(e.target.value) || 8)}
                className="w-full px-3 py-2 bg-secondary border border-border rounded-md"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" onPress={handleSave}>
              <Save className="h-4 w-4" /> Save
            </Button>
            <Button variant="secondary" size="sm" onPress={() => setIsEditing(false)}>
              <X className="h-4 w-4" /> Cancel
            </Button>
          </div>
        </div>
      ) : (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-x-6 gap-y-4 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Model</dt>
            <dd className="mt-1 break-all">{modelProvider === 'codex-cli' ? config.codexModel || 'Codex CLI default' : model}</dd>
            {modelProvider === 'api' && <dd className="mt-0.5 text-xs text-muted-foreground">{provider === 'openai' ? 'OpenAI' : provider}</dd>}
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Brain model provider</dt>
            <dd className="mt-1">{modelProvider === 'codex-cli' ? 'Local Codex CLI (ChatGPT subscription)' : 'Brain API key (metered)'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Poll interval</dt>
            <dd className="mt-1 tabular-nums">{formatPollInterval(pollIntervalMs)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Max Arms</dt>
            <dd className="mt-1 tabular-nums">{maxArms}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export function BrainPage() {
  usePageTitle('Coleo Observatory - Brain');

  const openWorkspaceRoute = useWorkspaceOpenRoute();
  const navigate = useCallback<Navigate>((pathname, search = '') => {
    openWorkspaceRoute({ pathname, search }, 'focus');
  }, [openWorkspaceRoute]);

  const statusQuery = useQuery({
    queryKey: brainKeys.status(),
    queryFn: async () => (await api.getBrainStatus()).brain,
    refetchInterval: 5000,
  });
  const status = statusQuery.data ?? null;
  const [config, setConfig] = useState<BrainConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [brainModels, setBrainModels] = useState<BrainModel[]>([]);
  const [brainModelsError, setBrainModelsError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [configRes, modelsRes] = await Promise.all([
        api.getBrainModelConfig(),
        api.getBrainModels()
          .then((response) => ({ ...response, error: null }))
          .catch((modelsError: unknown) => ({
            models: [] as BrainModel[],
            error: modelsError instanceof Error ? modelsError.message : 'Failed to load provider models',
          })),
      ]);
      setConfig(configRes.brain);
      setBrainModels(modelsRes.models);
      setBrainModelsError(modelsRes.error);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load brain status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = async () => {
    await Promise.all([statusQuery.refetch(), loadData()]);
  };

  const handleStart = async () => {
    setActionLoading('start');
    try {
      await api.startBrain();
      await statusQuery.refetch();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to start brain');
    } finally {
      setActionLoading(null);
    }
  };

  const handleStop = async () => {
    if (!confirm('Are you sure you want to stop the brain? This will halt all task processing.')) return;
    setActionLoading('stop');
    try {
      await api.stopBrain();
      await statusQuery.refetch();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to stop brain');
    } finally {
      setActionLoading(null);
    }
  };

  if (error || (statusQuery.error && !status)) {
    return (
      <div className="p-8">
        <WorkbenchSurface className="border-danger">
          <WorkbenchEmptyState
            title="Unable to load the Brain"
            description={`${error ?? statusQuery.error?.message}. Make sure the API server is running.`}
          />
        </WorkbenchSurface>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <WorkbenchHeader
        title="Brain"
        actions={
          <>
            <NavigationButton
              size="sm"
              aria-label="Open activity in Inbox"
              onPress={() => navigate('/messaging', '?facet=brain')}
            >
              <Inbox className="h-4 w-4" />
              Activity
            </NavigationButton>
            <Button variant="ghost" size="sm" onPress={handleRefresh} aria-label="Refresh Brain">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </>
        }
      />

      <div data-testid="brain-content" className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        <BrainResponsibilities config={config} onSaved={setConfig}>
        {status?.modelAccess ? <ModelAccessAlert modelAccess={status.modelAccess} /> : null}
        {statusQuery.error && status && <p role="status">Could not refresh Brain status. Showing the last response.</p>}
        {status ? <PlanningGateAlert status={status} onNavigate={navigate} /> : null}

        <BrainStatusSection
          status={status}
          isLoading={loading || statusQuery.isPending}
          actionLoading={actionLoading}
          onStart={handleStart}
          onStop={handleStop}
          onNavigate={navigate}
        />

        <BrainSwarmControls config={config} pollIntervalMs={status?.pollIntervalMs ?? config?.pollIntervalMs ?? 30000} onSaved={setConfig} />

        <BrainConfigSection
          config={config}
          models={brainModels}
          modelsError={brainModelsError}
          onUpdate={loadData}
        />
        </BrainResponsibilities>
      </div>
    </div>
  );
}
