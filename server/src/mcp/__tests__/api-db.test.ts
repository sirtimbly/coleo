import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

let directory: string;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), "coleo-api-db-"));
});

afterEach(() => {
	rmSync(directory, { recursive: true, force: true });
});

function mockCurl(body: string): void {
	const response = join(directory, "response");
	writeFileSync(response, body);
	const executable = join(directory, "curl");
	writeFileSync(executable, `#!/bin/sh\n/bin/cat '${response}'\n`);
	chmodSync(executable, 0o755);
}

function runClient(): string {
	// Bun resolves executable paths from the process's startup environment.
	const module = new URL("../api-db.ts", import.meta.url).href;
	const result = spawnSync(process.execPath, ["--eval", `
		import { ApiDatabase } from ${JSON.stringify(module)};
		try {
			const tasks = new ApiDatabase("http://fixture.invalid", "do-not-log-this-key").listTasks();
			console.log(JSON.stringify({ count: tasks.length, length: tasks[0]?.description.length }));
		} catch (error) { console.log(error.message); }
	`], { encoding: "utf8", env: { ...process.env, PATH: directory } });
	expect(result.status).toBe(0);
	return result.stdout;
}

test("task fetch accepts API responses larger than the default subprocess buffer", () => {
	const description = "x".repeat(2 * 1024 * 1024);
	mockCurl(`${JSON.stringify({ tasks: [{
		id: "large-task", subject: "large response", description,
		status: "pending", priority: "high", sourceType: "manual",
		createdAt: "2026-11-09T00:00:00Z", updatedAt: "2026-11-09T00:00:00Z",
	}] })}\n__HTTP_STATUS__:200`);
	expect(JSON.parse(runClient())).toEqual({ count: 1, length: description.length });
});

test("subprocess startup failures report their cause without exposing API credentials", () => {
	const message = runClient();
	expect(message).toContain("ENOENT");
	expect(message).not.toContain("do-not-log-this-key");
});
