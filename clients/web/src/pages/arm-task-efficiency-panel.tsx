import { useEffect, useState } from "react";
import { api } from "@/lib";
import type { ArmTaskEfficiency } from "../../../../server/src/shared/arm-task-efficiency";

function elapsed(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function ArmTaskEfficiencyPanel({ armId }: { armId: string }) {
  const key = `coleo-arm-efficiency-open:${armId}`;
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) === "true"; } catch { return false; }
  });
  const [stats, setStats] = useState<ArmTaskEfficiency | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api.getArmTaskEfficiency(armId);
        if (!closed) { setStats(result); setFailed(false); }
      } catch {
        if (!closed) setFailed(true);
      } finally {
        if (!closed) timer = setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => { closed = true; clearTimeout(timer); };
  }, [armId, open]);

  return (
    <details className="mt-3 border-y border-border py-2" open={open} onToggle={event => {
      const expanded = event.currentTarget.open;
      setOpen(expanded);
      try { localStorage.setItem(key, String(expanded)); } catch { /* The setting still works in memory. */ }
    }}>
      <summary className="cursor-pointer text-sm font-semibold">Task efficiency</summary>
      {open && (stats?.completedTasks ? (
        <>
          <dl className="mt-2 grid grid-cols-3 gap-2">
            {[
              ["Cost / task", stats.medianCost === null ? "—" : `$${stats.medianCost.toFixed(2)}${stats.estimateModel ? "*" : ""}`],
              ["Time / task", stats.medianTimeMs === null ? "—" : elapsed(stats.medianTimeMs)],
              ["Tokens / task", stats.medianTokens?.toLocaleString() ?? "—"],
            ].map(([label, value]) => (
              <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-semibold tabular-nums">{value}</dd></div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            Medians across {stats.completedTasks} completed {stats.completedTasks === 1 ? "task" : "tasks"}.
            {" "}Time includes this arm’s attempts on each task, excluding gaps between assignments.
            {" "}Cost and tokens use {stats.measuredTasks} with attributable usage.
            {stats.estimateModel && ` * Zero-cost tasks use current API rates for ${stats.estimateModel}.`}
          </p>
        </>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">{stats ? "No completed tasks recorded for this arm." :
          failed ? "Task efficiency is unavailable." : "Loading task efficiency…"}</p>
      ))}
    </details>
  );
}
