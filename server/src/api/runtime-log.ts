import type { Database } from "bun:sqlite";

type Service = "API" | "Brain" | "Arm Host";
type Level = "info" | "warning" | "error";
type Event = "started" | "connected" | "disconnected" | "state_saved" | "paused" | "resumed" | "request_failed";
interface Entry {
  time: string;
  service: Service;
  level: Level;
  event: Event;
  status?: number;
}

// Only structured events cross the hosting boundary. Never retain request URLs or exception text.
const history = new WeakMap<Database, Entry[]>();

export function recordRuntimeEvent(db: Database, entry: Omit<Entry, "time">): void {
  if (!process.env.COLEO_TENANT_SLUG) return;
  const rows = history.get(db) ?? [];
  rows.unshift({ ...entry, time: new Date().toISOString() });
  if (rows.length > 100) rows.pop();
  history.set(db, rows);
}

export function recentRuntimeEvents(db: Database): readonly Entry[] {
  return history.get(db) ?? [];
}
