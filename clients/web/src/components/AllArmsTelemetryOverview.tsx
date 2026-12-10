import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api, type AllArmsTelemetryResponse, type ArmActivityMetricsResponse } from '@/lib';
import { ArmActivityChart } from './ArmActivityChart';
import { ArmContextUsageChart } from './ArmContextUsageChart';
import { ArmCostUsageChart } from './ArmCostUsageChart';
import { aggregateContextSamples, mapAllArmCostSamples } from './all-arms-telemetry';
import { defaultTelemetryRange, TelemetryRangePicker } from './telemetry-range-picker';

interface AllArmsTelemetryOverviewProps {
  embedded?: boolean;
  contextBudget?: number;
}

export function AllArmsTelemetryOverview({
  embedded = false,
  contextBudget,
}: AllArmsTelemetryOverviewProps) {
  const [appliedRange, setAppliedRange] = useState(defaultTelemetryRange);
  const [telemetry, setTelemetry] = useState<AllArmsTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.getAllArmsTelemetry(appliedRange.start, appliedRange.end)
      .then((response) => {
        if (cancelled) return;
        setTelemetry(response);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : 'Failed to load arm telemetry');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appliedRange.end, appliedRange.start]);

  const activityMetrics: ArmActivityMetricsResponse | undefined = telemetry
    ? {
        armId: 'all',
        window: telemetry.window,
        buckets: telemetry.activity.buckets,
        summary: telemetry.activity.summary,
      }
    : undefined;
  const chartRange = telemetry
    ? {
        start: new Date(telemetry.window.start).getTime(),
        end: new Date(telemetry.window.end).getTime(),
      }
    : undefined;
  const contextSamples = telemetry ? aggregateContextSamples(telemetry.contextSamples) : undefined;
  const costSamples = telemetry ? mapAllArmCostSamples(telemetry.costSamples) : undefined;

  return (
    <section
      className={embedded ? 'space-y-1' : 'space-y-4 rounded-lg border border-border bg-surface/90 p-4'}
      aria-label={embedded ? 'All-arm telemetry controls and charts' : undefined}
      aria-labelledby={embedded ? undefined : 'telemetry-overview-title'}
    >
      <div className={`telemetry-filters flex flex-wrap items-center justify-between gap-2 ${embedded ? 'px-3 pt-2' : ''}`}>
        {embedded ? (
          <h2 className="text-xs font-medium text-muted-foreground">Fleet telemetry</h2>
        ) : (
          <div className="space-y-1">
            <div className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
              Telemetry Overview
            </div>
            <h2 id="telemetry-overview-title" className="text-sm font-semibold text-foreground">
              All-arm activity, context, and cost
            </h2>
            <p className="text-xs text-muted-foreground">
              {telemetry ? `${telemetry.armCount} registered arms` : 'All registered arms'} · exact applied date-time range
            </p>
          </div>
        )}
        <TelemetryRangePicker value={appliedRange} loading={loading} onApply={setAppliedRange} />
      </div>

      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger/10 px-3 py-4 text-sm text-danger">
          {error}
        </div>
      ) : !telemetry && loading ? (
        <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading all-arm telemetry...
        </div>
      ) : telemetry ? (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
          <ArmActivityChart
            armId={null}
            metrics={activityMetrics}
            title="Activity - All Arms"
            refreshMs={0}
          />
          <ArmContextUsageChart
            armId={null}
            contextBudget={contextBudget}
            samples={contextSamples}
            range={chartRange}
            title="Context Usage - All Arms"
          />
          <ArmCostUsageChart
            armId={null}
            samples={costSamples}
            range={chartRange}
            title="Cost Usage - All Arms"
          />
        </div>
      ) : null}
    </section>
  );
}
