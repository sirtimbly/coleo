import { describe, expect, it } from "bun:test";

import { Brain } from "../brain";

describe("Brain poll order", () => {
	it("runs idle prompting after status/task processing stages", async () => {
		const brain = new Brain({
			coleoDir: "/tmp",
			pollIntervalMs: 1000,
			verbose: false,
		});

		const calls: string[] = [];
		let schedulingPaused = false;
		const record = (name: string): void => {
			calls.push(name);
		};
		(brain as unknown as { apiRequest: (path: string) => Promise<unknown> }).apiRequest = async (path) => {
			if (path === "/api/tasks/handoff") {
				record("activatePreparedTaskHandoffs");
				return { handoffs: [] };
			}
			return null;
		};

		(
			brain as unknown as {
				checkInfrastructureHealth: () => Promise<{
					healthy: boolean;
					issues: string[];
					canWorkWithArms: boolean;
					components: {
						apiServer: { healthy: boolean };
						database: { healthy: boolean };
						maildir: { healthy: boolean };
					};
				}>;
			}
		).checkInfrastructureHealth = async () => {
			record("checkInfrastructureHealth");
			return {
				schedulingPaused,
				healthy: true,
				issues: [],
				canWorkWithArms: true,
				components: {
					apiServer: { healthy: true },
					database: { healthy: true },
					maildir: { healthy: true },
				},
			};
		};

		(brain as unknown as { processHumanMail: () => Promise<void> }).processHumanMail =
			async () => {
				record("processHumanMail");
			};
		(brain as unknown as { processArmQueue: () => Promise<void> }).processArmQueue =
			async () => {
				record("processArmQueue");
			};
		(
			brain as unknown as {
				processOperationalSignals: (_since?: string) => Promise<void>;
			}
		).processOperationalSignals = async () => {
			record("processOperationalSignals");
		};
		(
			brain as unknown as { checkResolvedBugsAndResumeTasks: () => Promise<void> }
		).checkResolvedBugsAndResumeTasks = async () => {
			record("checkResolvedBugsAndResumeTasks");
		};
		(brain as unknown as { checkArms: () => Promise<void> }).checkArms = async () => {
			record("checkArms");
		};
		(brain as unknown as { loadTasks: () => Promise<void> }).loadTasks = async () => {
			record("loadTasks");
		};
		(
			brain as unknown as { processArmAssistantOutputs: () => Promise<void> }
		).processArmAssistantOutputs = async () => {
			record("processArmAssistantOutputs");
		};
		(brain as unknown as { assignTasks: () => Promise<void> }).assignTasks =
			async () => {
				record("assignTasks");
			};
		(brain as unknown as { reviewBlockedTasks: () => Promise<void> }).reviewBlockedTasks =
			async () => {
				record("reviewBlockedTasks");
			};
		(
			brain as unknown as { assignInitialTasks: () => Promise<void> }
		).assignInitialTasks = async () => {
			record("assignInitialTasks");
		};
		(brain as unknown as { syncPlanTasks: () => Promise<boolean> }).syncPlanTasks =
			async () => {
				record("syncPlanTasks");
				return true;
			};
		(brain as unknown as { processInbox: () => Promise<void> }).processInbox =
			async () => {
				record("processInbox");
			};
		(
			brain as unknown as { checkDocUpdateTrigger: () => Promise<void> }
		).checkDocUpdateTrigger = async () => {
			record("checkDocUpdateTrigger");
		};
		(
			brain as unknown as { reEvaluatePlanProgress: () => Promise<void> }
		).reEvaluatePlanProgress = async () => {
			record("reEvaluatePlanProgress");
		};
		(brain as unknown as { promptIdleArms: () => Promise<void> }).promptIdleArms =
			async () => {
				record("promptIdleArms");
			};
		(brain as unknown as { saveState: () => Promise<void> }).saveState = async () => {
			record("saveState");
		};
		(
			brain as unknown as {
				notifyObservatory: (_event: "poll") => Promise<void>;
			}
		).notifyObservatory = async () => {
			record("notifyObservatory");
		};

		let monitoring = false;
		(brain as unknown as Record<string, unknown>).healthMonitor = {
			isMonitoring: () => monitoring,
			start: () => { monitoring = true; },
			stop: () => { monitoring = false; },
		};

		await brain.poll();

		expect(calls).toEqual([
			"checkInfrastructureHealth",
			"syncPlanTasks",
			"processHumanMail",
			"processArmQueue",
			"processOperationalSignals",
			"checkResolvedBugsAndResumeTasks",
			"activatePreparedTaskHandoffs",
			"checkArms",
			"loadTasks",
			"assignInitialTasks",
			"processArmAssistantOutputs",
			"loadTasks",
			"assignTasks",
			"reviewBlockedTasks",
			"processInbox",
			"checkDocUpdateTrigger",
			"reEvaluatePlanProgress",
			"promptIdleArms",
			"saveState",
			"notifyObservatory",
		]);
		expect(monitoring).toBe(true);
		schedulingPaused = true;
		await brain.poll();
		expect(monitoring).toBe(false);
		schedulingPaused = false;
		await brain.poll();
		expect(monitoring).toBe(true);
	});

	it("uses scheduling state from the health acknowledgement without a separate config request", async () => {
		const brain = new Brain({ coleoDir: "/tmp", pollIntervalMs: 1000, verbose: false });
		const mock = brain as unknown as Record<string, unknown>;
		const calls: string[] = [];
		let schedulingPaused = true;
		mock.apiRequest = async (path: string) => {
			calls.push(path);
			if (path === "/api/status") {
				const ok = { healthy: true };
				return { infrastructure: { database: ok, nats: ok, maildir: ok } };
			}
			return { result: { success: true }, schedulingPaused };
		};
		mock.syncPlanTasks = async () => { calls.push("plan"); return false; };
		mock.saveState = async () => {};
		mock.notifyObservatory = async () => {};
		const health = ["/api/status", "/api/brain/internal/infrastructure-health"];
		await brain.poll();
		expect(calls.splice(0)).toEqual(health);
		schedulingPaused = false;
		await brain.poll();
		expect(calls).toEqual([...health, "plan"]);
	});

	it("holds planning until the operator resumes coordination", async () => {
		const brain = new Brain({ coleoDir: "/tmp", pollIntervalMs: 1000, verbose: false });
		const mock = brain as unknown as Record<string, unknown>;
		const calls: string[] = [];
		let paused = true;
		mock.checkInfrastructureHealth = async () => ({
			healthy: true, components: { apiServer: { healthy: true }, database: { healthy: true } },
		});
		mock.apiRequest = async (path: string) => {
			expect(path).toBe("/api/brain/config/brain_operator_paused");
			return { value: paused ? "true" : null };
		};
		mock.syncPlanTasks = async () => { calls.push("plan"); return false; };
		mock.saveState = async () => calls.push("save");
		mock.notifyObservatory = async (event: string) => calls.push(event);
		await brain.poll();
		expect(calls).toEqual(["save", "paused"]);
		paused = false;
		await brain.poll();
		expect(calls).toEqual(["save", "paused", "plan", "save", "poll"]);
	});

	it("pauses message and work processing while the planning gate is blocked", async () => {
		const brain = new Brain({ coleoDir: "/tmp", pollIntervalMs: 1000, verbose: false });
		const calls: string[] = [];
		const privateBrain = brain as unknown as Record<string, unknown>;
		privateBrain.checkInfrastructureHealth = async () => ({
			healthy: true,
			issues: [],
			canWorkWithArms: true,
			components: {
				apiServer: { healthy: true },
				database: { healthy: true },
				maildir: { healthy: true },
			},
		});
		privateBrain.syncPlanTasks = async () => {
			calls.push("syncPlanTasks");
			return false;
		};
		privateBrain.processHumanMail = async () => calls.push("processHumanMail");
		privateBrain.processArmQueue = async () => calls.push("processArmQueue");
		privateBrain.processOperationalSignals = async () => calls.push("processOperationalSignals");
		privateBrain.apiRequest = async (path: string) => {
			if (path === "/api/tasks/handoff") calls.push("activatePreparedTaskHandoffs");
			return null;
		};
		privateBrain.saveState = async () => calls.push("saveState");
		privateBrain.notifyObservatory = async () => calls.push("notifyObservatory");

		await brain.poll();

		expect(calls).toEqual(["syncPlanTasks", "saveState", "notifyObservatory"]);
	});
});
