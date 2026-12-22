import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateConfig } from "../../config";
import { Brain } from "../brain";
import type { QueueMessage, Task } from "../../types";

interface ValidationRuntime {
  createBugInvestigationTask(id: string, payload: { title: string; description: string; source: string }): Promise<void>;
  createTaskViaApi(input: Partial<Task>): Promise<Task>;
  getTaskFromApi(id: string): Promise<Task | null>;
  patchTaskViaApi(id: string, patch: Partial<Task>): Promise<Task>;
  handleArmMessage(message: QueueMessage): Promise<void>;
  moveTaskToTop(id: string): Promise<boolean>;
  loadTasks(): Promise<void>;
  getStatusReportsWithIssues(): Promise<never[]>;
  handleTaskValidation(id: string, arm: string, approved: boolean, notes: string): Promise<void>;
  finalizeTaskCompletion(id: string, summary: string, artifacts: string[]): Promise<void>;
  sendToHuman(message: { subject: string }): Promise<void>;
  appendTaskComment(): Promise<void>;
  clearArmTaskAssignment(): Promise<void>;
  logActivity(): void;
}

let root: string;
let brain: ValidationRuntime;
let investigation: Task;
let finalized: string[];
let mail: string[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "coleo-investigation-"));
  brain = new Brain({ coleoDir: root, projectRoot: root, pollIntervalMs: 1000, verbose: false }) as unknown as ValidationRuntime;
  finalized = [];
  mail = [];
  brain.createTaskViaApi = async input => {
    investigation = { ...input, createdAt: new Date(), updatedAt: new Date(), status: "completing",
      artifacts: ["reproduction.txt"] } as Task;
    return investigation;
  };
  brain.getTaskFromApi = async id => id === investigation.id ? investigation : null;
  brain.patchTaskViaApi = async (_, patch) => Object.assign(investigation, patch);
  brain.finalizeTaskCompletion = async (id, _, artifacts) => {
    finalized.push(id);
    expect(artifacts).toEqual(["reproduction.txt"]);
    investigation.status = "completed";
  };
  brain.sendToHuman = async message => { mail.push(message.subject); };
  brain.appendTaskComment = brain.clearArmTaskAssignment = async () => {};
  brain.logActivity = () => {};
  await brain.createBugInvestigationTask("bug-1", { title: "Export fails", description: "CSV", source: "arm" });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

test("peer validation completes a generated investigation once without a human decision by default", async () => {
  await brain.handleTaskValidation(investigation.id, "peer", true, "Reproduced");
  await brain.handleTaskValidation(investigation.id, "peer", true, "Reproduced");
  expect(finalized).toEqual([investigation.id]);
  expect(mail).toEqual([]);
});

test("opting in requests review and turning it off does not clear a pending decision", async () => {
  await updateConfig({ brain: { responsibilityEnabled: { "bug-investigation-review": true } } }, root);
  await brain.handleTaskValidation(investigation.id, "peer", true, "Reproduced");
  expect(investigation.metadata?.humanReview).toMatchObject({ status: "pending", validationNotes: "Reproduced" });
  await updateConfig({ brain: { responsibilityEnabled: { "bug-investigation-review": false } } }, root);
  await brain.handleTaskValidation(investigation.id, "peer", true, "Reproduced");
  expect(mail).toHaveLength(1);
  expect(finalized).toEqual([]);
});

test("peer rejection still returns the investigation to the queue", async () => {
  await brain.handleTaskValidation(investigation.id, "peer", false, "Missing evidence");
  expect(investigation.status).toBe("pending");
  expect(finalized).toEqual([]);
  expect(mail).toEqual([]);
});

test("a bug fix or mismatched bug reference still requires review", async () => {
  investigation.sourceRef = "different-bug";
  await brain.handleTaskValidation(investigation.id, "peer", true, "Reviewed");
  expect(mail).toHaveLength(1);
  expect(finalized).toEqual([]);
});

test("the Inbox keeps worker and peer screenshots separate from artifact lists and mail", async () => {
  await updateConfig({ brain: { responsibilityEnabled: { "bug-investigation-review": true } } }, root);
  expect(investigation.description).toContain(".coleo/run/screenshots");
  const worker = "/uploads/worker/content?token=abc";
  const peer = "/uploads/peer/content?token=def";
  brain.sendToHuman = async message => { expect(JSON.stringify(message)).not.toContain("?token="); };
  const envelope = { id: "m1", from: "worker", to: "brain", timestamp: new Date() };
  brain.loadTasks = async () => {};
  brain.getStatusReportsWithIssues = async () => [];
  brain.moveTaskToTop = async () => true;
  brain.createTaskViaApi = async input => {
    expect(input.description).toContain("validate_task");
    expect(input.description).toContain("screenshot_path");
    expect(input.description).not.toContain(worker);
    return { ...input, id: "validation" } as Task;
  };
  await brain.handleArmMessage({ ...envelope, type: "task_complete", payload: {
    taskId: investigation.id, summary: "The export button disappeared.", artifacts: ["reproduction.txt"], screenshotPath: worker,
  } });
  expect(investigation.metadata?.completion).toMatchObject({ screenshotPath: worker });
  await brain.handleArmMessage({ ...envelope, id: "m2", from: "peer", type: "task_validation", payload: {
    taskId: investigation.id, approved: true, notes: "Reproduced", screenshotPath: peer,
  } });
  expect(investigation.metadata?.humanReview).toMatchObject({
    status: "pending", validationNotes: "Reproduced", screenshotPath: peer, artifacts: ["reproduction.txt"],
  });
  expect(investigation.metadata?.completion).toMatchObject({ screenshotPath: worker });
});

test("completion without artifacts still queues validation and accepts the legacy screenshot field", async () => {
  const screenshot = "/uploads/worker/content?token=abc";
  brain.loadTasks = async () => {};
  brain.getStatusReportsWithIssues = async () => [];
  brain.moveTaskToTop = async () => true;
  let description: string | undefined;
  brain.createTaskViaApi = async input => {
    description = input.description;
    return { ...input, id: "validation" } as Task;
  };
  await brain.handleArmMessage({
    id: "m1", from: "worker", to: "brain", type: "task_complete", timestamp: new Date(),
    payload: { taskId: investigation.id, summary: "Reproduced", screenshot_path: screenshot },
  });
  expect(description).toContain("Artifacts:\n- None");
  expect(investigation.artifacts).toEqual([]);
  expect(investigation.metadata?.completion).toMatchObject({ screenshotPath: screenshot });
});
