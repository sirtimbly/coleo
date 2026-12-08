import { tokenCost } from "./subscription-cost";
import type { Database } from "bun:sqlite";
import type { OpenRouterPricingEstimate } from "../lib/openrouter-pricing";
import type { ArmTaskEfficiency } from "../shared/arm-task-efficiency";

interface TaskSample {
  taskId: string;
  runId: string;
  elapsedMs: number;
  messageId: number | null;
  ambiguous: number;
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2;
}

export function readArmTaskEfficiency(db: Database, armId: string, rates?: OpenRouterPricingEstimate): ArmTaskEfficiency {
  // Closing a task can clear its assignee in the same update. Older run triggers
  // consequently say "cancelled"; the contemporaneous task transition is authoritative.
  const samples = db.query<TaskSample, [string, string]>(`
    WITH finished AS (
      SELECT r.work_id, MAX(julianday(r.ended_at)) AS completed_at
      FROM arm_runs r
      WHERE r.arm_id = ? AND r.work_kind = 'task' AND julianday(r.ended_at) >= julianday(r.started_at)
        AND (r.status = 'completed' OR EXISTS (
          SELECT 1 FROM entity_status_history h WHERE h.entity_type = 'task'
            AND h.entity_id = r.work_id AND h.changed_at = r.ended_at
            AND (h.status = 'completed' OR (h.status = 'completing' AND 'completed' = (
              SELECT next.status FROM entity_status_history next
              WHERE next.entity_type = 'task' AND next.entity_id = r.work_id AND next.changed_at > h.changed_at
              ORDER BY next.changed_at, next.id LIMIT 1
            )))
        ))
      GROUP BY r.work_id
    ), attempts AS (
      SELECT r.*, MAX(julianday(r.ended_at)) OVER (
        PARTITION BY r.work_id ORDER BY julianday(r.started_at), julianday(r.ended_at), r.id
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ) AS previous_end
      FROM finished f JOIN arm_runs r ON r.work_id = f.work_id AND r.work_kind = 'task' AND r.arm_id = ?
      WHERE julianday(r.ended_at) BETWEEN julianday(r.started_at) AND f.completed_at
    ), windows AS (
      SELECT *, MAX(julianday(started_at), COALESCE(previous_end, 0)) AS start_day FROM attempts
    )
    SELECT r.id AS runId, r.work_id AS taskId, ROUND((julianday(r.ended_at) - r.start_day) * 86400000) AS elapsedMs,
      m.id AS messageId, m.input_tokens AS input, m.output_tokens AS output, m.reasoning_tokens AS reasoning,
      m.cache_read_tokens AS cacheRead, m.cache_write_tokens AS cacheWrite, m.cost,
      (m.id IS NOT NULL AND m.run_id IS NULL AND EXISTS (
        SELECT 1 FROM arm_runs other WHERE other.arm_id = r.arm_id
          AND (other.work_kind <> 'task' OR other.work_id <> r.work_id)
          AND julianday(other.started_at) <= julianday(m.timestamp)
          AND (other.ended_at IS NULL OR julianday(other.ended_at) > julianday(m.timestamp))
      )) AS ambiguous
    FROM windows r LEFT JOIN arm_message_metrics m ON m.arm_id = r.arm_id
      AND m.timestamp >= strftime('%Y-%m-%dT%H:%M:%fZ', r.start_day)
      AND m.timestamp < strftime('%Y-%m-%dT%H:%M:%fZ', r.ended_at)
      AND (m.run_id IS NULL OR m.run_id = r.id)
    WHERE r.start_day <= julianday(r.ended_at)
  `).all(armId, armId);
  const tasks = new Map<string, { time: number; covered: boolean; tokens: number; billed: number; apiCost: number }>();
  const timedRuns = new Set<string>();
  for (const row of samples) {
    const task = tasks.get(row.taskId) ?? { time: 0, covered: true, tokens: 0, billed: 0, apiCost: 0 };
    tasks.set(row.taskId, task);
    if (!timedRuns.has(row.runId)) {
      task.time += row.elapsedMs;
      timedRuns.add(row.runId);
    }
    if (row.messageId === null || row.ambiguous) {
      task.covered = false;
      continue;
    }
    task.tokens += row.input + row.output + row.reasoning + row.cacheRead + row.cacheWrite;
    task.billed += row.cost;
    if (rates) task.apiCost += tokenCost([row.input, row.output, row.reasoning, row.cacheRead, row.cacheWrite], rates);
  }
  const completed = [...tasks.values()];
  const measured = completed.filter(task => task.covered);
  const estimated = Boolean(rates && measured.some(task => task.billed === 0 && task.tokens > 0));
  return {
    completedTasks: completed.length,
    measuredTasks: measured.length,
    medianTimeMs: median(completed.map(task => task.time)),
    medianTokens: median(measured.map(task => task.tokens)),
    medianCost: median(measured.map(task => estimated && task.billed === 0 ? task.apiCost : task.billed)),
    estimateModel: estimated ? rates!.matchedModel : null,
  };
}
