import { describe, it, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, mkdir, writeFile, rm } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { __promptTestables, generateTaskDetermination } from "../prompt-generator";
import { createSqliteBrainDb } from "../../db/brain-db-adapter";
import { CLASSIFICATION_PROMPT_TEMPLATES, getClassificationPrompt, getClassificationTools } from "../classification-prompts";

const NOW = new Date("2026-01-16T00:00:00Z").toISOString();

describe("classification prompt templates", () => {
	for (const classification of ["architect", "development", "qa", "documentation", "verify", "bug_fix", "default"]) {
		it(`defines a scoped contract for ${classification}`, () => {
			const prompt = getClassificationPrompt(classification);
			expect(prompt).toContain("general-purpose arm");
			expect(prompt).toContain("concrete verification evidence");
			expect(prompt).toContain("Specific");
			expect(prompt).toContain(CLASSIFICATION_PROMPT_TEMPLATES[classification]!);
			expect(prompt).toContain("Relevant Tool Context");
		});
	}

	it("falls back safely for unknown classifications", () => {
		expect(getClassificationPrompt("custom-domain")).toContain(CLASSIFICATION_PROMPT_TEMPLATES.default!);
	});

	it("keeps universal tools while narrowing specialized context", () => {
		const qaTools = getClassificationTools("qa");
		expect(qaTools).toContain("complete_task");
		expect(qaTools).toContain("report_bug");
		expect(qaTools).not.toContain("update_documentation");
		expect(getClassificationTools("unknown")).toContain("get_full_briefing");
	});
});

describe("classification execution matrix", () => {
	for (const classification of ["architect", "development", "qa", "documentation"]) {
		it(`gives a general-purpose arm ${classification} instructions`, () => {
			const instructions = __promptTestables.generateInstructions({
				id: `task-${classification}`,
				subject: `${classification} task`,
				description: "Execute the assigned work",
				status: "pending",
				priority: "normal",
				classification,
				createdAt: new Date("2026-01-01T00:00:00Z"),
				updatedAt: new Date("2026-01-01T00:00:00Z"),
			});
			expect(instructions).toContain("general-purpose arm");
			expect(instructions).toContain("blocks_parent");
			expect(instructions).toContain("parentReleased");
			expect(instructions.toLowerCase()).toContain(classification === "qa" ? "qa-specific" : `${classification}-specific`);
		});
	}
});

function createTestDb(): Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      domain TEXT,
      phase TEXT,
      assigned_to TEXT,
      assigned_arms TEXT DEFAULT '[]',
      consensus_status TEXT,
      dependency_blocked INTEGER DEFAULT 0,
      source_type TEXT,
      source_ref TEXT,
      order_key TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE task_dependencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      depends_on_task_id TEXT NOT NULL,
      dependency_type TEXT,
      auto_detected INTEGER,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

function insertTask(db: Database, options: {
  id: string;
  subject: string;
  status?: string;
  priority?: string;
  domain?: string | null;
  phase?: string | null;
  consensus_status?: string | null;
  source_ref?: string | null;
  order_key?: string | null;
}) {
  db.run(
    `INSERT INTO tasks (id, subject, description, status, priority, domain, phase, assigned_arms, consensus_status, dependency_blocked, source_type, source_ref, order_key, created_at, updated_at)
     VALUES (?, ?, 'desc', ?, ?, ?, ?, '[]', ?, 0, 'plan', ?, ?, ?, ?)`,
    [
      options.id,
      options.subject,
      options.status ?? "pending",
      options.priority ?? "normal",
      options.domain ?? null,
      options.phase ?? null,
      options.consensus_status ?? null,
      options.source_ref ?? "test",
      options.order_key ?? null,
      NOW,
      NOW,
    ]
  );
}

describe("prompt-generator dependencies", () => {
  it("extracts dependencies from the current plan section", async () => {
    const root = await mkdtemp(join(tmpdir(), "coleo-plan-"));
    const projectDir = join(root, ".project");
    await mkdir(projectDir, { recursive: true });

    const plan = `## Phase 2: Progressive Planning
- [ ] Build scheduling loop

### Dependencies
- Phase 1: Task Classification
- Database migrations complete
`;
    await writeFile(join(projectDir, "plan.md"), plan, "utf-8");

    const result = await __promptTestables.readCurrentPlan(root);
    expect(result.dependencies).toEqual([
      "Phase 1: Task Classification",
      "Database migrations complete",
    ]);

    await rm(root, { recursive: true, force: true });
  });

  it("merges plan and keyword-based dependencies", () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);
    insertTask(db, {
      id: "phase1-db",
      subject: "Phase 1 Database Schema",
      status: "in_progress",
      phase: "Phase 1",
    });

    const result = __promptTestables.collectDependenciesForTask(brainDb, {
      taskId: "phase2-api",
      subject: "Build API endpoints",
      phaseLabel: "Phase 2",
      planDependencies: ["Phase 1 Database Schema", "Missing feature X"],
    });

    expect(result.dependencies).toHaveLength(1);
    const dep = result.dependencies[0]!;
    expect(dep.taskId).toBe("phase1-db");
    expect(dep.blocking).toBe(true);
    expect(dep.reason).toContain(`Plan dependency "Phase 1 Database Schema"`);
    expect(dep.reason).toContain("API typically requires database schema");

    expect(result.planUpdateReasons.some(reason => reason.includes("Missing feature X"))).toBe(true);

    db.close();
  });

  it("creates plan-update tasks when dependencies cannot be resolved", () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    __promptTestables.ensurePlanDependencyTask(brainDb, {
      phaseLabel: "Phase 9",
      reasons: ["Missing tracked dependency: Unknown Service"],
      now: NOW,
    });

    const planUpdateTask = db
      .query(`SELECT subject, description FROM tasks WHERE subject LIKE 'Update plan dependencies%' ORDER BY created_at DESC LIMIT 1`)
      .get() as { subject: string; description: string } | undefined;

    expect(planUpdateTask).toBeDefined();
    expect(planUpdateTask!.subject).toBe("Update plan dependencies for Phase 9");
    expect(planUpdateTask!.description).toContain("Missing tracked dependency");

    db.close();
  });

  it("does not create duplicate plan-update tasks", () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    __promptTestables.ensurePlanDependencyTask(brainDb, {
      phaseLabel: "Phase 9",
      reasons: ["Missing tracked dependency: X"],
      now: NOW,
    });
    __promptTestables.ensurePlanDependencyTask(brainDb, {
      phaseLabel: "Phase 9",
      reasons: ["Missing tracked dependency: Y"],
      now: NOW,
    });

    const count = db
      .query(`SELECT COUNT(*) as cnt FROM tasks WHERE subject = 'Update plan dependencies for Phase 9'`)
      .get() as { cnt: number };
    expect(count.cnt).toBe(1);

    db.close();
  });

  it("treats unassigned pending work as next pending task, not active task", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    insertTask(db, {
      id: "pending-high",
      subject: "High priority pending work",
      status: "pending",
      priority: "high",
      phase: "Phase 1",
      order_key: "b",
    });
    insertTask(db, {
      id: "pending-normal",
      subject: "Normal pending work",
      status: "pending",
      priority: "normal",
      phase: "Phase 1",
      order_key: "a",
    });

    const result = await generateTaskDetermination({
      projectRoot: process.cwd(),
      coleoDir: process.cwd(),
      db: brainDb,
    });

    expect(result.task?.id).toBe("pending-normal");
    expect(result.reasoning).toContain("Returning next pending task from database");

    db.close();
  });

  it("recommends the global claim queue head even when another phase dominates", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);
    insertTask(db, { id: "queue-head", subject: "First dependency-ordered task", phase: "Phase 1", order_key: "a" });
    for (let i = 0; i < 3; i++) {
      insertTask(db, { id: `later-${i}`, subject: "Later phase task", phase: "Phase 19", order_key: `z${i}` });
    }
    const result = await generateTaskDetermination({ projectRoot: process.cwd(), coleoDir: process.cwd(), db: brainDb });
    expect(result.task?.id).toBe("queue-head");
    db.close();
  });

  it("does not recommend another Arm's active task to a new Arm", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);
    insertTask(db, { id: "owned", subject: "Already claimed", status: "in_progress", phase: "Phase 1" });
    db.run("UPDATE tasks SET assigned_to = 'other-arm' WHERE id = 'owned'");
    insertTask(db, { id: "available", subject: "Next task", phase: "Phase 1", order_key: "a" });
    const result = await generateTaskDetermination({ projectRoot: process.cwd(), coleoDir: process.cwd(), db: brainDb }, { armId: "new-arm" });
    expect(result.task?.id).toBe("available");
    const ownerResult = await generateTaskDetermination({ projectRoot: process.cwd(), coleoDir: process.cwd(), db: brainDb }, { armId: "other-arm" });
    expect(ownerResult.task?.id).toBe("owned");
    db.close();
  });

  it("selects validation follow-ups instead of unassigned completing work", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    insertTask(db, {
      id: "original-task",
      subject: "Original task",
      status: "completing",
      phase: "Phase 1",
    });
    insertTask(db, {
      id: "validation-task",
      subject: "Validate completion: Original task",
      status: "pending",
      priority: "high",
      phase: "Phase 1",
      source_ref: "original-task",
      order_key: "a",
    });
    insertTask(db, {
      id: "next-task",
      subject: "Next implementation task",
      status: "pending",
      phase: "Phase 1",
      order_key: "b",
    });

    const validation = await generateTaskDetermination({
      projectRoot: process.cwd(),
      coleoDir: process.cwd(),
      db: brainDb,
    });
    expect(validation.task?.id).toBe("validation-task");
    expect(validation.reasoning).toContain("Returning next pending task");

    const sameWorker = await generateTaskDetermination(
      {
        projectRoot: process.cwd(),
        coleoDir: process.cwd(),
        db: brainDb,
      },
      { excludeVerificationForTaskIds: ["original-task"] },
    );
    expect(sameWorker.task?.id).toBe("next-task");

    db.close();
  });

  it("falls back across phases when dominant phase has no assignable work", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    insertTask(db, {
      id: "phase-stale-1",
      subject: "Completed stale 1",
      status: "completed",
      priority: "normal",
      phase: "Phase stale",
    });
    insertTask(db, {
      id: "phase-stale-2",
      subject: "Completed stale 2",
      status: "completed",
      priority: "normal",
      phase: "Phase stale",
    });
    insertTask(db, {
      id: "phase-stale-3",
      subject: "Completed stale 3",
      status: "completed",
      priority: "normal",
      phase: "Phase stale",
    });

    insertTask(db, {
      id: "phase-fresh-pending",
      subject: "Fresh pending work",
      status: "pending",
      priority: "high",
      phase: "Phase fresh",
    });

    const result = await generateTaskDetermination({
      projectRoot: process.cwd(),
      coleoDir: process.cwd(),
      db: brainDb,
    });

    expect(result.task?.id).toBe("phase-fresh-pending");
    expect(result.reasoning).toContain("Returning next pending task from database");

    db.close();
  });

  it("skips the just-completed task and its verify follow-up when excluded", async () => {
    const db = createTestDb();
    const brainDb = createSqliteBrainDb(db);

    insertTask(db, {
      id: "task-old",
      subject: "Implement API endpoint",
      status: "claimed",
      priority: "high",
      phase: "Phase 1",
    });
    insertTask(db, {
      id: "verify-race1",
      subject: "Verify & Polish: Implement API endpoint",
      status: "pending",
      priority: "high",
      phase: "Phase 1",
      source_ref: "task-old",
    });
    insertTask(db, {
      id: "task-next",
      subject: "Update API docs",
      status: "pending",
      priority: "normal",
      phase: "Phase 1",
    });

    const result = await generateTaskDetermination(
      {
        projectRoot: process.cwd(),
        coleoDir: process.cwd(),
        db: brainDb,
      },
      {
        excludeTaskIds: ["task-old"],
        excludeVerificationForTaskIds: ["task-old"],
      },
    );

    expect(result.task?.id).toBe("task-next");
    expect(result.reasoning).toContain("Returning next pending task from database");

    db.close();
  });
});
