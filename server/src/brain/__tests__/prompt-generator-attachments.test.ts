import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";

import { generateContextBundle } from "../prompt-generator";
import type {
  BrainArmListFilters,
  BrainBugListFilters,
  BrainBugRecord,
  BrainDb,
  BrainDiscoveryListFilters,
  BrainStatusReportListFilters,
  BrainTaskCreateInput,
  BrainTaskDependencyRecord,
  BrainTaskDependencyUpsertInput,
  BrainTaskListFilters,
  BrainTaskPatchInput,
  BrainTaskRecord,
} from "../db-client";

class MockBrainDb implements BrainDb {
  constructor(private readonly tasks: BrainTaskRecord[], private readonly bugs: BrainBugRecord[] = []) {}

  listTasks(filters?: BrainTaskListFilters): BrainTaskRecord[] {
    let rows = [...this.tasks];

    if (filters?.statuses?.length) {
      const statuses = new Set(filters.statuses);
      rows = rows.filter((task) => statuses.has(task.status));
    }

    if (filters?.excludeStatuses?.length) {
      const excluded = new Set(filters.excludeStatuses);
      rows = rows.filter((task) => !excluded.has(task.status));
    }

    if (filters?.limit !== undefined) {
      rows = rows.slice(0, filters.limit);
    }

    return rows;
  }

  getTask(taskId: string): BrainTaskRecord | null {
    return this.tasks.find((task) => task.id === taskId) ?? null;
  }

  createTask(input: BrainTaskCreateInput): BrainTaskRecord {
    throw new Error(`Not implemented for test: ${input.subject}`);
  }

  updateTask(_taskId: string, _patch: BrainTaskPatchInput): BrainTaskRecord {
    throw new Error("Not implemented for test");
  }

  listBugs(_filters?: BrainBugListFilters) {
    return this.bugs;
  }

  getBug(bugId: string) {
    return this.bugs.find((bug) => bug.id === bugId) ?? null;
  }

  listDiscoveries(_filters?: BrainDiscoveryListFilters) {
    return [];
  }

  listStatusReports(_filters?: BrainStatusReportListFilters) {
    return [];
  }

  listTaskDependencies(_taskId: string): BrainTaskDependencyRecord[] {
    return [];
  }

  upsertTaskDependency(_input: BrainTaskDependencyUpsertInput): void {}

  listArms(_filters?: BrainArmListFilters) {
    return [];
  }
}

describe("prompt generator attachments", () => {
  const createdDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      createdDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  it("includes task image attachments in the generated context bundle", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "coleo-prompt-bundle-"));
    createdDirs.push(projectRoot);

    const db = new MockBrainDb([
      {
        id: "task-attach-1",
        blockerResponse: "Ship the private registry option.",
        subject: "Investigate screenshot issue",
        description: "Review the attached UI screenshot and diagnose the problem.",
        status: "pending",
        priority: "high",
        sourceType: "email",
        sourceRef: null,
        phase: null,
        domain: "frontend",
        classification: "development",
        assignedTo: null,
        dependencyBlocked: false,
        consensusStatus: null,
        sortOrder: null,
        orderKey: null,
        createdAt: "2026-02-01T00:00:00.000Z",
        updatedAt: "2026-02-01T00:00:00.000Z",
        completedAt: null,
        context: {
          attachments: [
            {
              uploadId: "upload-42",
              kind: "image",
              filename: "broken-modal.png",
              mimeType: "image/png",
              sizeBytes: 4096,
              contentUrl: "https://assets.example.test/uploads/upload-42/content?token=abc",
            },
          ],
        },
      },
    ]);

    const result = await generateContextBundle(
      {
        projectRoot,
        coleoDir: projectRoot,
        db,
      },
      "task-attach-1",
    );

    expect(result?.fullOutput).toContain("Operator decision on the blocker:\nShip the private registry option.");

    expect(result).not.toBeNull();
    expect(result?.context.attachments).toContain("## ATTACHED IMAGES");
    expect(result?.fullOutput).toContain("broken-modal.png");
    expect(result?.fullOutput).toContain(
      "![broken-modal.png](https://assets.example.test/uploads/upload-42/content?token=abc)",
    );
  });
});


describe("briefing record identity", () => {
  const now = "2026-02-01T00:00:00.000Z";
  const task: BrainTaskRecord = {
    id: "bug-investigate-1", subject: "Investigate Bug: source", description: "Investigate",
    status: "pending", priority: "high", sourceType: "discovery", sourceRef: "bug-source",
    phase: null, domain: "bug_fix", classification: "development", assignedTo: null,
    dependencyBlocked: false, consensusStatus: null, sortOrder: null, orderKey: null,
    createdAt: now, updatedAt: now, completedAt: null,
  };
  const source: BrainBugRecord = {
    id: "bug-source", title: "source", description: "source defect", source: "system_detected",
    status: "resolved", priority: "high", assigneeArmId: null, errorDetails: null,
    createdAt: now, updatedAt: now,
  };
  const followup: BrainBugRecord = { ...source, id: "bug-followup", title: "routing defect", status: "investigating" };

  async function briefing(tasks: BrainTaskRecord[], bugs: BrainBugRecord[], id: string): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "coleo-identity-"));
    try {
      const result = await generateContextBundle({ projectRoot: root, coleoDir: root, db: new MockBrainDb(tasks, bugs) }, id);
      expect(result).not.toBeNull();
      return result!.fullOutput;
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  it("separately identifies a task and its verified resolved source bug", async () => {
    const output = await briefing([task], [source, followup], task.id);
    expect(output).toContain('Task ID: "bug-investigate-1"');
    expect(output).toContain('Verified source bug ID: "bug-source" (current status: resolved)');
    expect(output).toContain("Use complete_task");
    expect(output).toContain(".coleo/run/screenshots");
    expect(output).toContain("screenshot_path");
    expect(output).toContain("do not reopen or resolve it merely because the task status changed");
    expect(output).not.toContain('bug_id: "bug-investigate-1"');
    expect(output).not.toContain("bug-followup");
    expect(followup.status).toBe("investigating");
  });

  it("tells peer reviewers how to attach an Inbox screenshot to the validation verdict", async () => {
    const validation = { ...task, id: "review-1", subject: "Validate completion: Export", sourceRef: task.id };
    const output = await briefing([validation], [], validation.id);
    expect(output).toContain("Use validate_task with this task_id");
    expect(output).toContain("screenshot_path");
    expect(output).toContain(".coleo/run/screenshots");
    expect(output).not.toContain("Use complete_task with this task_id");
  });

  it("uses task instructions even for bug-named task-only work", async () => {
    const output = await briefing([{ ...task, id: "bug-fix-task", sourceRef: null }], [], "bug-fix-task");
    expect(output).toContain('Task ID: "bug-fix-task"');
    expect(output).toContain("Use complete_task");
    expect(output).not.toContain("update_bug_status");
  });

  it("reports missing or invalid investigation mappings without substituting an ID", async () => {
    for (const sourceRef of [null, "missing-bug", "bug-followup-missing"]) {
      const output = await briefing([{ ...task, sourceRef }], [followup], task.id);
      expect(output).toContain("No verified source bug mapping is available");
      expect(output).not.toContain("Verified source bug ID");
      expect(output).not.toContain('bug_id: "bug-investigate-1"');
    }
  });

  it("uses bug-specific guidance for an actual bug record", async () => {
    const output = await briefing([], [followup], followup.id);
    expect(output).toContain('Bug ID: "bug-followup" (current status: investigating)');
    expect(output).toContain("update_bug_status");
    expect(output).not.toContain('Task ID: "bug-followup"');
  });
});
