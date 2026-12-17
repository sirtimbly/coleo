import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateConfig } from "../../config";
import { Brain } from "../brain";
import type { Task } from "../../types";

interface ValidationRuntime {
  createBugInvestigationTask(id: string, payload: { title: string; description: string; source: string }): Promise<void>;
  createTaskViaApi(input: Partial<Task>): Promise<Task>;
  getTaskFromApi(id: string): Promise<Task | null>;
  patchTaskViaApi(id: string, patch: Partial<Task>): Promise<Task>;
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
