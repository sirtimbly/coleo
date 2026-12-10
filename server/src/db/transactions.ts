/**
 * Database Transaction Utilities
 * 
 * Provides safe transaction wrapping for multi-step database operations.
 * Ensures atomicity, consistency, and proper error handling.
 * 
 * NOTE: Activity logging has been moved to JetStream - see src/nats/jetstream.ts
 * The activity table is deprecated and will be removed in a future migration.
 */

import { Database } from "bun:sqlite";
import { subjectToken } from "../nats/subject-token";
import { eventStore } from "../nats/jetstream";

/**
 * Result of a transaction operation
 */
export interface TransactionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Transaction options
 */
export interface TransactionOptions {
  /** How many times to retry the transaction if it fails due to locks */
  maxRetries?: number;
  /** Delay between retries in milliseconds */
  retryDelayMs?: number;
  /** Whether to log transaction details for debugging */
  debug?: boolean;
}

/**
 * Execute a function within a database transaction
 * Automatically handles rollback on error and provides retry logic
 */
export async function withTransaction<T>(
  db: Database,
  operation: (db: Database) => T | Promise<T>,
  options: TransactionOptions = {}
): Promise<TransactionResult<T>> {
  const { maxRetries = 3, retryDelayMs = 100, debug = false } = options;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (debug) {
        console.log(`[Transaction] Starting attempt ${attempt + 1}/${maxRetries + 1}`);
      }

      // Start the transaction
      const transactionFn = db.transaction(() => {
        return operation(db);
      });

      const data = await transactionFn();

      if (debug) {
        console.log(`[Transaction] Success on attempt ${attempt + 1}`);
      }

      return {
        success: true,
        data,
      };

    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      
      if (debug) {
        console.log(`[Transaction] Failed attempt ${attempt + 1}: ${errorMessage}`);
      }

      // Check if this is a retry-able error (database locks, etc.)
      const isRetryable = errorMessage.includes('BUSY') || 
                         errorMessage.includes('LOCKED') ||
                         errorMessage.includes('database is locked');

      if (isRetryable && attempt < maxRetries) {
        if (debug) {
          console.log(`[Transaction] Retrying in ${retryDelayMs}ms...`);
        }
        await new Promise(resolve => setTimeout(resolve, retryDelayMs));
        continue;
      }

      // Final failure or non-retryable error
      return {
        success: false,
        error: errorMessage,
      };
    }
  }

  return {
    success: false,
    error: `Transaction failed after ${maxRetries + 1} attempts`,
  };
}

/**
 * Execute multiple operations in a single transaction
 * Each operation receives the database instance
 */
export async function withMultiOperation<T>(
  db: Database,
  operations: Array<(db: Database) => void | Promise<void>>,
  finalResult?: () => T,
  options: TransactionOptions = {}
): Promise<TransactionResult<T | void>> {
  return withTransaction(
    db,
    async (db) => {
      for (const operation of operations) {
        await operation(db);
      }
      return finalResult ? finalResult() : undefined;
    },
    options
  );
}

/**
 * Create a task with dependencies in a single transaction
 */
export async function createTaskWithDependencies(
  db: Database,
  taskData: {
    id: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    source_type?: string;
    source_ref?: string;
    phase?: string;
    domain?: string;
    assigned_to?: string;
    metadata?: string;
  },
  dependencies: Array<{
    depends_on_task_id: string;
    dependency_type?: string;
    reason?: string;
  }> = []
): Promise<TransactionResult<void>> {
  return withTransaction(db, (db) => {
    const now = new Date().toISOString();

    // Insert the task
    db.run(`
      INSERT INTO tasks (
        id, subject, description, status, priority, source_type, source_ref, 
        phase, domain, assigned_to, metadata, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      taskData.id,
      taskData.subject,
      taskData.description,
      taskData.status,
      taskData.priority,
      taskData.source_type || 'manual',
      taskData.source_ref || null,
      taskData.phase || null,
      taskData.domain || null,
      taskData.assigned_to || null,
      taskData.metadata || '{}',
      now,
      now,
    ]);

    // Insert dependencies
    for (const dep of dependencies) {
      db.run(`
        INSERT INTO task_dependencies (
          task_id, depends_on_task_id, dependency_type, auto_detected, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `, [
        taskData.id,
        dep.depends_on_task_id,
        dep.dependency_type || 'finish_to_start',
        0, // explicitly specified
        dep.reason || null,
        now,
      ]);
    }
  });
}

/**
 * Update arm status and log activity atomically
 * Activity is now logged to JetStream, not SQLite
 */
export async function updateArmStatusWithActivity(
  db: Database,
  armId: string,
  status: string,
  activityDetails: {
    action: string;
    target?: string;
    details?: Record<string, unknown>;
  }
): Promise<TransactionResult<void>> {
  return withTransaction(db, (db) => {
    const now = new Date().toISOString();

    // Update arm status
    db.run(`
      UPDATE arms 
      SET status = ?, updated_at = ?, last_activity_at = ?
      WHERE id = ?
    `, [status, now, now, armId]);

    // Log activity to JetStream (fire-and-forget, don't block the transaction)
    if (eventStore.isInitialized()) {
      const subject = `coleo.events.arm.${subjectToken(armId)}.${activityDetails.action}`;
      eventStore.publishEvent(subject, {
        type: activityDetails.action,
        armId,
        data: { ...activityDetails.details },
        timestamp: now,
      }).catch(err => {
        console.error(`[transactions] Failed to publish activity event: ${err}`);
      });
    }
  });
}

/**
 * Resolve the claim top-K policy.
 *
 * K is the number of top-ranked pending tasks that are eligible for claim at
 * any moment. A fixed K can be configured via the `claim_top_k` config key
 * (integer >= 1). Otherwise K defaults dynamically to the number of active
 * (non-stopped) arms so concurrent arms can each claim their rank-ordered
 * task without rejecting legitimate in-order claims.
 *
 * Returns null when the schema cannot evaluate the policy (missing tables) -
 * callers should treat that as "guard not enforceable" and skip enforcement.
 */
function resolveClaimTopK(db: Database): number | null {
  try {
    const configRow = db
      .query("SELECT value FROM config WHERE key = 'claim_top_k'")
      .get() as { value: string } | null;
    const fixed = Number.parseInt(configRow?.value ?? "", 10);
    if (Number.isFinite(fixed) && fixed >= 1) {
      return fixed;
    }
  } catch {
    // config table missing - fall through to dynamic default
  }

  try {
    const armsRow = db
      .query("SELECT COUNT(*) as count FROM arms WHERE status != 'stopped'")
      .get() as { count: number } | null;
    return Math.max(1, armsRow?.count ?? 1);
  } catch {
    return null;
  }
}

/**
 * Enforce that a claim targets a task within the top-K claimable tasks.
 *
 * The claimable set mirrors task determination: status 'pending', unassigned,
 * and not dependency-blocked, ranked by order_key (fractional indexing) with
 * created_at as tiebreak. Re-claiming a task already assigned to the same arm
 * is allowed (idempotent). Must run inside the assignment transaction so the
 * rank check and the claim update are atomic.
 */
function enforceTopKClaim(db: Database, taskId: string, armId: string): void {
  const task = db
    .query("SELECT status, assigned_to FROM tasks WHERE id = ?")
    .get(taskId) as { status: string; assigned_to: string | null } | null;

  if (task?.assigned_to === armId) {
    return;
  }

  const k = resolveClaimTopK(db);
  if (k === null) {
    console.warn(
      `[transactions] claim top-K guard skipped: schema cannot evaluate policy`,
    );
    return;
  }

  let orderBy = "created_at ASC";
  try {
    const columns = db
      .query("PRAGMA table_info(tasks)")
      .all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === "order_key")) {
      orderBy = "order_key ASC NULLS LAST, created_at ASC";
    }
  } catch {
    // keep created_at fallback ordering
  }

  let eligibleIds: string[];
  try {
    const rows = db
      .query(
        `SELECT id FROM tasks
         WHERE status = 'pending'
           AND (assigned_to IS NULL OR assigned_to = '')
           AND COALESCE(dependency_blocked, 0) = 0
         ORDER BY ${orderBy}`,
      )
      .all() as Array<{ id: string }>;
    eligibleIds = rows.map((row) => row.id);
  } catch (err) {
    console.warn(
      `[transactions] claim top-K guard skipped: eligibility query failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  const rank = eligibleIds.indexOf(taskId);
  if (rank === -1) {
    throw new Error(
      `Task not claimable: ${taskId} is not a pending, unassigned, unblocked task (status: ${task?.status ?? "unknown"})`,
    );
  }
  if (rank >= k) {
    throw new Error(
      `Task ${taskId} is rank ${rank + 1} in the claimable queue; only the top ${k} task(s) may be claimed (claim_top_k policy)`,
    );
  }
}

/**
 * Update task assignment with consensus tracking atomically
 */
export async function assignTaskToArm(
  db: Database,
  taskId: string,
  armId: string,
  role: 'primary' | 'watcher' = 'primary',
  isClaim: boolean = false
): Promise<TransactionResult<{ needsMoreArms?: boolean }>> {
  return withTransaction(db, async (db) => {
    const now = new Date().toISOString();

    // Validate task exists before trying to assign (prevents FK constraint failures)
    const taskExists = db.query("SELECT id FROM tasks WHERE id = ?").get(taskId) as { id: string } | null;
    if (!taskExists) {
      throw new Error(`Task not found: ${taskId} - the task may have been deleted or never existed in this database`);
    }

    // Claims must target a top-ranked claimable task. Enforced inside the
    // transaction so the rank check and assignment update are atomic.
    if (isClaim) {
      enforceTopKClaim(db, taskId, armId);
    }

    // Update task assignment
    const updateFields = ['assigned_to = ?'];
    const updateValues = [armId];

    if (isClaim) {
      updateFields.push('status = ?', 'claimed_at = ?');
      updateValues.push('claimed', now);
    }

    updateFields.push('updated_at = ?');
    updateValues.push(now);
    updateValues.push(taskId);

    db.run(`
      UPDATE tasks
      SET ${updateFields.join(', ')}
      WHERE id = ?
    `, updateValues);

    // Add or update consensus entry
    db.run(`
      INSERT OR REPLACE INTO task_arm_consensus (
        task_id, arm_id, role, status, created_at, updated_at
      ) VALUES (?, ?, ?, 'pending', ?, ?)
    `, [taskId, armId, role, now, now]);

    // Log the assignment to JetStream
    if (eventStore.isInitialized()) {
      eventStore.publishEvent(`coleo.events.task.${subjectToken(taskId)}.assigned`, {
        type: "task_assigned",
        data: { armId, role },
        timestamp: now,
      }).catch(() => {});
    }

    // Auto-assign watcher arms if this is a primary assignment
    let needsMoreArms = false;
    if (role === 'primary') {
      const taskRow = db.query("SELECT domain FROM tasks WHERE id = ?").get(taskId) as { domain: string | null };
      const watchersResult = await autoAssignWatcherArms(db, taskId, armId, taskRow?.domain || undefined);
      if (watchersResult.success && watchersResult.data) {
        // Log watcher assignments to JetStream
        if (eventStore.isInitialized()) {
          eventStore.publishEvent(`coleo.events.task.${subjectToken(taskId)}.watchers_assigned`, {
            type: "auto_assigned_watchers",
            data: { watchers: watchersResult.data.watchersAssigned },
            timestamp: now,
          }).catch(() => {});
        }
        needsMoreArms = watchersResult.data.needsMoreArms;
      }
    }

    return { needsMoreArms };
  });
}

/**
 * Auto-assign watcher arms when a task is claimed.
 * Watchers are general-purpose; task classification must not route by arm identity.
 */
export async function autoAssignWatcherArms(
  db: Database,
  taskId: string,
  primaryArmId: string,
  _taskDomain?: string
): Promise<TransactionResult<{ watchersAssigned: string[]; needsMoreArms: boolean }>> {
  return withTransaction(db, (db) => {
    const now = new Date().toISOString();

    // Get max arms per task from config
    const configRow = db.query("SELECT value FROM config WHERE key = 'max_arms_per_task'").get() as { value: string } | null;
    const maxArms = parseInt(configRow?.value || "3", 10);

    // Get current consensus entries for this task
    const currentEntries = db.query("SELECT COUNT(*) as count FROM task_arm_consensus WHERE task_id = ?").get(taskId) as { count: number };
    const currentCount = currentEntries.count;

    // Calculate how many more arms we can assign (max - current)
    const armsToAssign = Math.max(0, maxArms - currentCount);
    if (armsToAssign === 0) {
      return { watchersAssigned: [], needsMoreArms: false };
    }

    // Find available arms (not already assigned to this task, not the primary arm)
    let availableArms = db.query(`
      SELECT id, name, status
      FROM arms
      WHERE id != ?
        AND status IN ('idle', 'running')
        AND id NOT IN (SELECT arm_id FROM task_arm_consensus WHERE task_id = ?)
    `).all(primaryArmId, taskId) as Array<{ id: string; name: string; status: string }>;

    // Preserve database order. Arm domain is legacy metadata, not a routing capability.
    const prioritizedArms = availableArms;

    // Assign up to armsToAssign watchers
    const watchersAssigned: string[] = [];
    for (let i = 0; i < Math.min(armsToAssign, prioritizedArms.length); i++) {
      const watcherArm = prioritizedArms[i];
      if (watcherArm) {
        db.run(`
          INSERT OR REPLACE INTO task_arm_consensus (
            task_id, arm_id, role, status, created_at, updated_at
          ) VALUES (?, ?, ?, 'watching', ?, ?)
        `, [taskId, watcherArm.id, 'watcher', now, now]);

        watchersAssigned.push(watcherArm.id);
      }
    }

    // Check if we need more arms than we could assign
    const needsMoreArms = watchersAssigned.length < armsToAssign;

    return { watchersAssigned, needsMoreArms };
  });
}

/**
 * Update infrastructure health components atomically
 */
export async function updateInfrastructureHealth(
  db: Database,
  components: Array<{
    component: string;
    healthy: boolean;
    optional?: boolean;
    error?: string;
  }>,
  acceptedPlan?: import("../shared/plan-task-review").AcceptedPlan,
): Promise<TransactionResult<void>> {
  return withTransaction(db, (db) => {
    const now = new Date().toISOString();

    if (acceptedPlan && components.some(c => c.component === "brain_planning_gate" && c.healthy)) {
      const previous = db.query<{ value: string }, []>("SELECT value FROM config WHERE key = 'accepted_plan_tasks'").get();
      const prior = previous && JSON.parse(previous.value) as typeof acceptedPlan | null;
      const addedIds = [...new Set([...(prior?.hash === acceptedPlan.hash ? prior.addedIds : []), ...acceptedPlan.addedIds])];
      db.run("INSERT OR REPLACE INTO config (key, value, updated_at) VALUES ('accepted_plan_tasks', ?, ?)",
        [JSON.stringify({ hash: acceptedPlan.hash, addedIds }), now]);
    }

    for (const comp of components) {
      db.run(`
        INSERT OR REPLACE INTO infrastructure_health 
        (component, healthy, optional, error, last_check, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [
        comp.component,
        comp.healthy ? 1 : 0,
        comp.optional ? 1 : 0,
        comp.error || null,
        now,
        now,
      ]);
    }
  });
}

/**
 * Record context compression and update arm budget usage atomically
 */
export async function recordContextCompressionWithBudgetUpdate(
  db: Database,
  compressionData: {
    armId: string;
    taskId: string;
    originalTokens: number;
    compressedTokens: number;
    compressionRatio: number;
    removedContent: any[];
    workInProgress?: string;
    estimatedCost: number;
  }
): Promise<TransactionResult<{ compressionId: number }>> {
  return withTransaction(db, async (tx) => {
    const now = new Date().toISOString();
    
    // 1. Record the context compression
    const compressionResult = tx.run(
      `INSERT INTO context_compressions
       (arm_id, task_id, original_tokens, compressed_tokens, compression_ratio,
        removed_content, work_in_progress, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        compressionData.armId,
        compressionData.taskId,
        compressionData.originalTokens,
        compressionData.compressedTokens,
        compressionData.compressionRatio,
        JSON.stringify(compressionData.removedContent),
        compressionData.workInProgress || null,
        now,
      ]
    );

    // 2. Update the arm's context budget usage
    tx.run(
      `UPDATE arms SET context_budget_used = context_budget_used + ? WHERE id = ?`,
      [compressionData.estimatedCost, compressionData.armId]
    );

    return {
      compressionId: Number(compressionResult.lastInsertRowid)
    };
  });
}
