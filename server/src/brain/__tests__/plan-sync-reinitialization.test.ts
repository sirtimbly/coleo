import { acquirePlanEvaluation } from "../../project-setup/evaluation-lock";
import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { Hono } from "hono";
import { initDatabase, type Database } from "../../db";
import { LocalWorkspaceAccess } from "../../workspace";
import { createBrainRoutes } from "../../api/routes/brain";
import { createProjectSetupRoutes } from "../../api/routes/project-setup";
import { normalizeCommandEnvelope } from "../../api/brain-command-ingress";
import { projectCommandEnvelopeToMessages } from "../../api/brain-message-bridge";

import { BRAIN_API_CREDIT_MESSAGE } from "../model-access";
import { Brain } from "../brain";
import type { Arm, Task } from "../../types";
import type { PlanFormatter } from "../../project-setup/service";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => (
    rm(directory, { recursive: true, force: true })
  )));
});

describe("Brain plan synchronization", () => {
	it("wakes for a saved revision and returns that revision's blocker or approval through the API", async () => {
		const { brain, task } = await createPlanSyncFixture(async (content) => {
			if (!content.includes("owner: QA")) throw new Error("Plan validation failed: name the verification owner.");
			return { content, mode: "ai" };
		});
		const worker = brain as unknown as {
			projectRoot: string;
			waitForPlanSave: (interval: number) => Promise<void>;
			apiRequest: (path: string, init?: RequestInit) => Promise<unknown>;
		};
		let stored = task;
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "db", listTasks: async () => [stored],
			createTask: async () => stored, patchTask: async (_id, patch) => (stored = { ...stored, ...patch }),
		});
		const db = await initDatabase(":memory:");
		try {
			const app = new Hono<{ Variables: { db: Database } }>();
			app.use("*", async (c, next) => { c.set("db", db); await next(); });
			app.route("/api/brain", createBrainRoutes());
			app.route("/api/project-setup", createProjectSetupRoutes({
				workspace: new LocalWorkspaceAccess(worker.projectRoot),
				coleoDir: join(worker.projectRoot, ".coleo"),
				publishCommand: async (_, body) => {
					const envelope = normalizeCommandEnvelope(body);
					expect(projectCommandEnvelopeToMessages(db, envelope, { streamName: "coleo-commands", streamSeq: null })).toBe(true);
					return { id: envelope.id };
				},
			}));
			worker.apiRequest = async (path, init) => {
				const response = await app.request(path, init);
				return response.ok ? response.json() : null;
			};
			const plan = await readFile(join(worker.projectRoot, ".project/plan.md"), "utf8");
			const save = async (content: string) => {
				const response = await app.request("/api/project-setup/file", {
					method: "PUT", headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ path: ".project/plan.md", kind: "document", content }),
				});
				const body = await response.json() as { evaluationId: string };
				const { evaluationId } = body;
				expect(typeof evaluationId).toBe("string");
				return async () => (await app.request(`/api/project-setup/evaluations/${evaluationId}`)).json();
			};
			const waiting = worker.waitForPlanSave(20000);
			const blocked = await save(plan);
			await waiting;
			expect(await blocked()).toMatchObject({ status: "failed", error: expect.stringContaining("name the verification owner") });
			expect(stored.status).toBe("blocked");
			const superseded = await save(`${plan}\nAnother edit`);
			const accepted = await save(`${plan}\nVerification owner: QA`);
			await worker.waitForPlanSave(0);
			expect(await superseded()).toMatchObject({ status: "failed", error: expect.stringContaining("latest saved revision") });
			await worker.waitForPlanSave(0);
			expect(await accepted()).toEqual({ status: "completed", error: null });
			expect(stored.status).toBe("pending");
		} finally { db.close(); }
	});
  it("recreates unchanged plan tasks after the task database is replaced", async () => {
    const { brain, syncPlanTasks, task } = await createPlanSyncFixture();
    let createCalls = 0;
    const databaseIds = ["database-one", "database-two"];

    setPlanSyncApi(brain, {
      databaseInstanceId: async () => databaseIds.shift() || "database-two",
      listTasks: async () => [],
      createTask: async () => {
        createCalls += 1;
        return task;
      },
    });

    await syncPlanTasks();
    await syncPlanTasks();

    expect(createCalls).toBe(2);
  });

  it("preserves intentional task deletion within the same database", async () => {
    const { brain, syncPlanTasks, task } = await createPlanSyncFixture();
    let createCalls = 0;

    setPlanSyncApi(brain, {
      databaseInstanceId: async () => "database-one",
      listTasks: async () => [],
      createTask: async () => {
        createCalls += 1;
        return task;
      },
    });

    await syncPlanTasks();
    await syncPlanTasks();

    expect(createCalls).toBe(1);
  });

  it("retries an unchanged plan when task creation fails", async () => {
    const { brain, syncPlanTasks, task } = await createPlanSyncFixture();
    let createCalls = 0;

    setPlanSyncApi(brain, {
      databaseInstanceId: async () => "database-one",
      listTasks: async () => [],
      createTask: async () => {
        createCalls += 1;
        return createCalls === 1 ? null : task;
      },
    });

    await syncPlanTasks();
    await syncPlanTasks();

    expect(createCalls).toBe(2);
  });

	it("uses the evaluated plan order when creating a new project queue", async () => {
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async () => ({
			mode: "ai",
			content: `# Plan

## Phase 1: Foundation

Choose the stack before feature implementation.

### Tasks
- [ ] Choose the server and frontend stack
- [ ] Implement the first technical requirement
`,
		}));
		const createdSubjects: string[] = [];
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [],
			createTask: async (input) => {
				createdSubjects.push(input.subject);
				return { ...task, id: input.id || task.id, subject: input.subject };
			},
		});

		expect(await syncPlanTasks()).toBe(true);
		expect(createdSubjects).toEqual([
			"Choose the server and frontend stack",
			"Implement the first technical requirement",
		]);
	});

	it("notifies the user before blocking every active task when planning fails", async () => {
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async () => {
			throw new Error("The plan is missing a deployable architecture");
		});
		const events: string[] = [];
		const notifications: Array<{ subject: string; body: string }> = [];
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [task],
			createTask: async () => task,
			patchTask: async (_taskId, patch) => {
				events.push(`block:${patch.blockedCategory}`);
				return { ...task, status: patch.status || task.status };
			},
			sendToHuman: async (message) => {
				notifications.push(message);
				events.push("mail");
			},
			listArms: async () => [{
				id: "arm-1",
				status: "busy",
				currentTaskId: task.id,
			}],
			sendPromptToArm: async (_armId, _prompt, options) => {
				events.push(`interrupt:${options?.interrupt === true}`);
				return true;
			},
			patchArm: async (_armId, patch) => {
				events.push(`arm:${patch.status}`);
				return true;
			},
		});

		expect(await syncPlanTasks()).toBe(false);
		expect(events).toEqual([
			"mail",
			"interrupt:true",
			"arm:planning_blocked",
			"block:planning",
		]);
		expect(notifications[0]?.body).toContain("Problem: The plan is missing a deployable architecture");
		expect(notifications[0]?.body).toContain("What to change: Review .project/plan.md");
	});

	it("retains the persisted planning cause after Brain state is reinitialized", async () => {
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async () => {
			throw new Error("The plan is missing a deployable architecture");
		});
		let storedTask = task;
		const notifications: Array<{ subject: string; body: string }> = [];
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [storedTask],
			createTask: async () => storedTask,
			patchTask: async (_taskId, patch) => {
				storedTask = { ...storedTask, ...patch };
				return storedTask;
			},
			sendToHuman: async (message) => {
				notifications.push(message);
			},
		});

		expect(await syncPlanTasks()).toBe(false);
		const privateBrain = brain as unknown as {
			planningErrorsByPlanHash: Map<string, string>;
			lastPlanningFailureFingerprint: string | null;
		};
		privateBrain.planningErrorsByPlanHash.clear();
		privateBrain.lastPlanningFailureFingerprint = null;
		expect(await syncPlanTasks()).toBe(false);

		expect(notifications).toHaveLength(2);
		expect(notifications[1]?.body).toContain("Problem: The plan is missing a deployable architecture");
		expect(notifications[1]?.body).not.toContain("project plan is still in the planning-failure state");
	});

	it("resumes an unchanged plan when its saved API credit block belongs to a previous provider", async () => {
		let calls = 0;
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async content => {
			if (++calls === 1) throw new Error(BRAIN_API_CREDIT_MESSAGE);
			return { content, mode: "ai" };
		});
		let storedTask = task;
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "db",
			listTasks: async () => [storedTask],
			createTask: async () => storedTask,
			patchTask: async (_id, patch) => (storedTask = { ...storedTask, ...patch }),
		});
		expect(await syncPlanTasks()).toBe(false);
		expect(await syncPlanTasks()).toBe(false);
		expect(calls).toBe(1);
		const root = (brain as unknown as { projectRoot: string }).projectRoot;
		await writeFile(join(root, ".coleo/config.toml"), '[brain]\nmodel_provider = "codex-cli"\n');
		expect(await syncPlanTasks()).toBe(true);
		expect(calls).toBe(2);
	});

	it("retries an unchanged plan after a provider failure and sends actionable guidance", async () => {
		let formatterCalls = 0;
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async (content) => {
			formatterCalls += 1;
			if (formatterCalls === 1) {
				throw new Error("Plan formatter returned 500 Internal Server Error: provider overloaded");
			}
			return { content, mode: "ai" };
		});
		let storedTask = task;
		const notifications: Array<{ subject: string; body: string }> = [];
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [storedTask],
			createTask: async () => storedTask,
			patchTask: async (_taskId, patch) => {
				storedTask = { ...storedTask, ...patch };
				return storedTask;
			},
			sendToHuman: async (message) => {
				notifications.push(message);
			},
		});

		expect(await syncPlanTasks()).toBe(false);
		expect(await syncPlanTasks()).toBe(true);
		expect(formatterCalls).toBe(2);
		expect(notifications).toHaveLength(1);
		expect(notifications[0]?.body).toContain(
			"The model provider failed before it could assess the plan",
		);
		expect(notifications[0]?.body).toContain("The plan documents do not need to change");
		expect(notifications[0]?.body).toContain("retry the unchanged plan automatically");
	});

	it.each([
		"Plan formatter omitted source context",
		"Plan formatter timed out while evaluating with a model (request deadline: 900 seconds)",
		"The operation timed out.",
	])("retries an unchanged plan after %s", async (failure) => {
		let formatterCalls = 0;
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async (content) => {
			formatterCalls += 1;
			if (formatterCalls === 1) throw new Error(failure);
			return { content, mode: "ai" };
		});
		let storedTask = task;
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [storedTask],
			createTask: async () => storedTask,
			patchTask: async (_taskId, patch) => {
				storedTask = { ...storedTask, ...patch };
				return storedTask;
			},
		});

		expect(await syncPlanTasks()).toBe(false);
		expect(await syncPlanTasks()).toBe(true);
		expect(formatterCalls).toBe(2);
	});

	it("retries a real concurrent plan edit without blocking work or overwriting the edit", async () => {
		let planPath = "";
		let calls = 0;
		let latestContent = "";
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async (content) => {
			calls += 1;
			if (calls === 1) {
				latestContent = content + "\nUser decision: preserve this constraint.\n";
				await writeFile(planPath, latestContent);
				return { content: content + "\nStale evaluation.\n", mode: "ai" };
			}
			expect(content).toBe(latestContent);
			return { content, mode: "ai" };
		});
		planPath = join((brain as unknown as { projectRoot: string }).projectRoot, ".project/plan.md");
		const events: string[] = [];
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [task],
			createTask: async () => task,
			patchTask: async (_id, patch) => {
				events.push("task");
				return { ...task, ...patch };
			},
			sendToHuman: async () => { events.push("mail"); },
			listArms: async () => [{ id: "arm-1", status: "busy" }],
			patchArm: async () => { events.push("arm"); return true; },
			sendPromptToArm: async () => { events.push("interrupt"); return true; },
		});
		(brain as unknown as { reportPlanningGate: () => Promise<boolean> }).reportPlanningGate =
			async () => { events.push("gate"); return true; };

		expect(await syncPlanTasks()).toBe(false);
		expect(events).toEqual([]);
		expect(await readFile(planPath, "utf-8")).toBe(latestContent);
		expect(await syncPlanTasks()).toBe(true);
		expect(calls).toBe(2);
		expect(await readFile(planPath, "utf-8")).toContain("User decision: preserve this constraint.");
	});

	it("recovers a persisted write-conflict blocker without requiring another plan edit", async () => {
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture();
		const planPath = join((brain as unknown as { projectRoot: string }).projectRoot, ".project/plan.md");
		const contentHash = createHash("sha256").update(await readFile(planPath)).digest("hex");
		const stateHash = createHash("sha256").update(planPath + "\0" + contentHash).digest("hex");
		let storedTask: Task = {
			...task,
			status: "blocked",
			blockedCategory: "planning",
			blockedReason: "Project planning must succeed before work can resume: Workspace file changed before write: .project/plan.md [planning-state:" + stateHash + "]",
		};
		let armResumed = false;
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one",
			listTasks: async () => [storedTask],
			createTask: async () => storedTask,
			patchTask: async (_id, patch) => {
				storedTask = { ...storedTask, ...patch };
				return storedTask;
			},
			listArms: async () => [{ id: "arm-1", status: "planning_blocked" }],
			patchArm: async (_id, patch) => {
				armResumed = patch.status === "idle" && patch.planningBlocked === false;
				return true;
			},
		});

		expect(await syncPlanTasks()).toBe(true);
		expect(storedTask.status).toBe("pending");
		expect(armResumed).toBe(true);
	});

	it("defers to interactive preparation without blocking tasks, then retries", async () => {
		let calls = 0;
		const { brain, syncPlanTasks, task } = await createPlanSyncFixture(async (content) => {
			calls += 1;
			return { content, mode: "ai" };
		});
		const projectRoot = (brain as unknown as { projectRoot: string }).projectRoot;
		setPlanSyncApi(brain, {
			databaseInstanceId: async () => "database-one", listTasks: async () => [task], createTask: async () => task,
			patchTask: async (_id, patch) => {
				expect(patch.status).not.toBe("blocked");
				return { ...task, ...patch };
			},
		});
		const release = await acquirePlanEvaluation(join(projectRoot, ".coleo"));
		try {
			expect(await syncPlanTasks()).toBe(false);
			expect(calls).toBe(0);
		} finally { release?.(); }
		expect(await syncPlanTasks()).toBe(true);
		expect(calls).toBe(1);
	});

	it("resumes only system-owned planning blockers with a planning-state marker", async () => {
		const { brain, task } = await createPlanSyncFixture();
		const patched: string[] = [];
		const privateBrain = brain as unknown as {
			listAllTasksFromApi: () => Promise<Task[]>;
			patchTaskViaApi: (taskId: string, patch: Partial<Task>) => Promise<Task | null>;
			resumePlanningBlockedTasks: () => Promise<void>;
		};
		privateBrain.listAllTasksFromApi = async () => [
			{
				...task,
				id: "system-planning",
				status: "blocked",
				blockedCategory: "planning",
				blockedReason: "Planning failed [planning-state:abc123]",
			},
			{
				...task,
				id: "untrusted-planning",
				status: "blocked",
				blockedCategory: "planning",
				blockedReason: "Arm supplied this category",
			},
		];
		privateBrain.patchTaskViaApi = async (taskId) => {
			patched.push(taskId);
			return task;
		};

		await privateBrain.resumePlanningBlockedTasks();

		expect(patched).toEqual(["system-planning"]);
	});

	it("delivers and clears a deferred startup prompt for an initialized arm", async () => {
		const { brain } = await createPlanSyncFixture();
		const prompts: string[] = [];
		const configs: Record<string, unknown>[] = [];
		const privateBrain = brain as unknown as {
			arms: Map<string, Arm>;
			templates: { loadInitialArmPrompt: () => Promise<string> };
			getArmFromApi: () => Promise<{
				id: string;
				name: string;
				domain: string;
				harness: string;
				status: string;
				config: Record<string, unknown>;
			}>;
			hasReceivedInitialTasks: () => Promise<boolean>;
			sendPromptToArm: (_armId: string, prompt: string) => Promise<boolean>;
			patchArmViaApi: (
				_armId: string,
				patch: { config?: Record<string, unknown> },
			) => Promise<boolean>;
			logActivity: () => void;
			assignInitialTasks: () => Promise<void>;
		};
		privateBrain.arms.set("arm-1", {
			id: "arm-1",
			name: "Arm 1",
			agent: "opencode",
			status: "idle",
			startedAt: new Date(),
		});
		privateBrain.templates.loadInitialArmPrompt = async () => "Common instructions";
		privateBrain.getArmFromApi = async () => ({
			id: "arm-1",
			name: "Arm 1",
			domain: "general",
			harness: "opencode-api",
			status: "idle",
			config: { deferredInitialPrompt: "System identity", preserved: true },
		});
		privateBrain.hasReceivedInitialTasks = async () => true;
		privateBrain.sendPromptToArm = async (_armId, prompt) => {
			prompts.push(prompt);
			return true;
		};
		privateBrain.patchArmViaApi = async (_armId, patch) => {
			if (patch.config) configs.push(patch.config);
			return true;
		};
		privateBrain.logActivity = () => {};

		await privateBrain.assignInitialTasks();

		expect(prompts).toEqual(["System identity\n\n---\n\nCommon instructions"]);
		expect(configs).toEqual([{ preserved: true }]);
		expect(privateBrain.arms.get("arm-1")?.status).toBe("busy");
		await privateBrain.assignInitialTasks();
		expect(prompts).toHaveLength(1);
	});
});

async function createPlanSyncFixture(planFormatter?: PlanFormatter): Promise<{
  brain: Brain;
	syncPlanTasks: () => Promise<boolean>;
  task: Task;
}> {
  const projectRoot = await mkdtemp(join(tmpdir(), "coleo-plan-sync-"));
  temporaryDirectories.push(projectRoot);
  await mkdir(join(projectRoot, ".project"), { recursive: true });
  await writeFile(
    join(projectRoot, ".project", "plan.md"),
    "# Plan\n\n## Phase 1: Foundation\n\n### Tasks\n- [ ] Restore project tasks\n",
    "utf-8",
  );

  const brain = new Brain({
    coleoDir: join(projectRoot, ".coleo"),
    pollIntervalMs: 1000,
    projectRoot,
    verbose: false,
		planFormatter: planFormatter || (async (content) => ({ content, mode: "structured" })),
  });
  const task: Task = {
    id: "phase-1-restore-project-tasks",
    subject: "Restore project tasks",
    description: "Restore project tasks",
    status: "pending",
    priority: "normal",
    sourceType: "plan",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  return {
    brain,
    syncPlanTasks: () => (
      brain as unknown as { syncPlanTasks: () => Promise<boolean> }
    ).syncPlanTasks(),
    task,
  };
}

function setPlanSyncApi(
  brain: Brain,
  implementations: {
    databaseInstanceId: () => Promise<string>;
		listTasks: (options?: unknown) => Promise<Task[]>;
		createTask: (input: { id?: string; subject: string }) => Promise<Task | null>;
		patchTask?: (taskId: string, patch: Partial<Task>) => Promise<Task | null>;
		sendToHuman?: (message: { subject: string; body: string }) => Promise<void>;
		listArms?: () => Promise<Array<{ id: string; status: string; currentTaskId?: string }>>;
		sendPromptToArm?: (
			armId: string,
			prompt: string,
			options?: { interrupt?: boolean },
		) => Promise<boolean>;
		patchArm?: (
			armId: string,
			patch: { status?: string; planningBlocked?: boolean },
		) => Promise<boolean>;
  },
): void {
  const privateBrain = brain as unknown as {
    getBrainConfigBoolean: () => Promise<boolean>;
    getBrainConfigValue: () => Promise<string>;
    listTasksFromApi: () => Promise<Task[]>;
		createTaskViaApi: (input: { id?: string; subject: string }) => Promise<Task | null>;
		patchTaskViaApi: (taskId: string, patch: Partial<Task>) => Promise<Task | null>;
		sendToHuman: (message: { subject: string; body: string }) => Promise<void>;
		listArmsFromApi: () => Promise<Array<{ id: string; status: string; currentTaskId?: string }>>;
		sendPromptToArm: (
			armId: string,
			prompt: string,
			options?: { interrupt?: boolean },
		) => Promise<boolean>;
		patchArmViaApi: (
			armId: string,
			patch: { status?: string; planningBlocked?: boolean },
		) => Promise<boolean>;
		reportPlanningGate: () => Promise<boolean>;
		reportPlanningGateReady: () => Promise<void>;
		reportBrainModelAccess: () => Promise<void>;
  };
  privateBrain.getBrainConfigBoolean = async () => true;
  privateBrain.getBrainConfigValue = implementations.databaseInstanceId;
  privateBrain.listTasksFromApi = implementations.listTasks;
  privateBrain.createTaskViaApi = implementations.createTask;
	privateBrain.patchTaskViaApi = implementations.patchTask || (async () => null);
	privateBrain.sendToHuman = implementations.sendToHuman || (async () => {});
	privateBrain.listArmsFromApi = implementations.listArms || (async () => []);
	privateBrain.sendPromptToArm = implementations.sendPromptToArm || (async () => true);
	privateBrain.patchArmViaApi = implementations.patchArm || (async () => true);
	privateBrain.reportPlanningGate = async () => true;
	privateBrain.reportPlanningGateReady = async () => {};
	privateBrain.reportBrainModelAccess = async () => {};
}
