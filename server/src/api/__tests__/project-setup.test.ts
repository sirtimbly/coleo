import { acquirePlanEvaluation } from "../../project-setup/evaluation-lock";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { updateInfrastructureHealth } from "../../db/transactions";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

import { parsePlanFile } from "../../brain/plan-parser";
import {
	BrainModelAccessError,
	detectBrainModelAccessIssue,
	parseBrainModelAccessIssue,
} from "../../brain/model-access";
import { LocalWorkspaceAccess } from "../../workspace";
import { formatErrorResponse } from "../middleware/error";
import { createProjectSetupRoutes } from "../routes/project-setup";
import {
	getWorkbenchToolbarProjectionPaths,
	materializeWorkbenchToolbarTemplates,
} from "../workbench-toolbar-projection";

function createTestDb(): Database {
	const db = new Database(":memory:");
	db.exec(`
		CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
		CREATE TABLE tasks (
			id TEXT PRIMARY KEY,
			subject TEXT NOT NULL,
			description TEXT NOT NULL,
			status TEXT NOT NULL,
			priority TEXT NOT NULL,
			source_type TEXT,
			source_ref TEXT,
			phase TEXT,
			domain TEXT,
			classification TEXT,
			assigned_to TEXT,
			dependency_blocked INTEGER DEFAULT 0,
			sort_order INTEGER,
			order_key TEXT,
			plan_line_uid TEXT,
			tags TEXT DEFAULT '[]',
			metadata TEXT DEFAULT '{}',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			completed_at TEXT,
			blocked_at TEXT, blocked_reason TEXT, blocked_category TEXT, blocked_recheck_at TEXT,
			blocked_last_checked_at TEXT, blocked_review_count INTEGER, blocked_needs_human INTEGER,
			blocked_human_notified_at TEXT, blocked_review_arm_id TEXT, blocked_review_started_at TEXT
		);
		CREATE TABLE arms (
			id TEXT PRIMARY KEY,
			status TEXT NOT NULL,
			current_task_id TEXT,
			current_task_subject TEXT
		);
		CREATE TABLE arm_state_machine (
			arm_id TEXT PRIMARY KEY,
			state TEXT NOT NULL,
			current_task_id TEXT,
			current_task_subject TEXT
		);
		CREATE TABLE infrastructure_health (
			component TEXT PRIMARY KEY,
			healthy INTEGER NOT NULL,
			optional INTEGER NOT NULL,
			error TEXT,
			last_check TEXT NOT NULL,
			updated_at TEXT NOT NULL
		);
	`);
	return db;
}

describe("project setup routes", () => {
	let root: string;
	let db: Database;
	let workspace: LocalWorkspaceAccess;
	let app: Hono<{ Variables: { db: Database } }>;
	let formatterError: string | undefined;
	let formatterCalls = 0;
	let formatterEffect: (() => Promise<void>) | undefined;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "coleo-project-setup-api-"));
		db = createTestDb();
		formatterError = undefined;
		formatterCalls = 0;
		formatterEffect = undefined;
		app = new Hono<{ Variables: { db: Database } }>();
		app.use("*", async (c, next) => {
			c.set("db", db);
			await next();
		});
		app.onError((error, c) => formatErrorResponse(c, error));
		workspace = new LocalWorkspaceAccess(root);
		app.route("/api/project-setup", createProjectSetupRoutes({
			workspace,
			coleoDir: join(root, ".coleo"),
			formatter: async (content) => {
				formatterCalls += 1;
				await formatterEffect?.();
				return {
				mode: "structured",
				formatterError,
				content: content.includes("### Deliverables")
					? content
					: `${content.trimEnd()}\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] Build the first release\n`,
				};
			},
		}));
	});

	it("drafts from a changed goal without preserving obsolete phases or writing the plan", async () => {
		const previous = "# Legacy portal\n\n## Phase 1: Billing\n### Deliverables\n- [x] Implement invoices\n\n## Phase 2: Tax integration\n";
		const goal = "Interview five customers about weekend staffing.";
		const draft = "# Staffing study\n\n## Phase 1: Interviews\n### Deliverables\n- [ ] Recruit five participants\n";
		const workspace = new LocalWorkspaceAccess(root);
		await workspace.writeText(".project/plan.md", previous);
		await mkdir(join(root, ".coleo"), { recursive: true });
		await writeFile(join(root, ".coleo/config.toml"), '[brain]\napi_key = "test-key"\n');
		const request = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (_url: RequestInfo | URL, init?: RequestInit) => {
			const { messages } = JSON.parse(String(init?.body));
			expect(messages[0].content).toContain("supersedes conflicting objectives");
			expect(messages[0].content).not.toContain("Return JSON with a phases array");
			expect(messages[1].content).toContain("Tax integration");
			expect(messages[1].content).toContain(goal);
			return Response.json({ choices: [{ message: { content: draft } }] });
		}, { preconnect: fetch.preconnect }));
		const generate = (goal: string) => app.request("/api/project-setup/draft", {
			method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: previous, goal }),
		});
		try {
			expect((await generate("  ")).status).toBe(400);
			expect((await generate("x".repeat(4001))).status).toBe(400);
			const response = await generate(goal);
			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({ draft });
			expect(request).toHaveBeenCalledTimes(1);
			request.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "# Missing deliverables" } }] }));
			expect((await generate(goal)).status).toBe(400);
			expect((await workspace.readText(".project/plan.md"))?.content).toBe(previous);
			expect(db.query("SELECT count(*) AS n FROM tasks").get()).toEqual({ n: 0 });
		} finally { request.mockRestore(); }
	});

	it("rejects stale editor content before calling the model", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		await workspace.writeText(".project/plan.md", "Newer plan from Brain");
		const response = await app.request("/api/project-setup/prepare", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ sourcePath: ".project/plan.md", content: "Old editor text", expectedHash: "stale" }),
		});
		expect(response.status).toBe(409);
		expect(formatterCalls).toBe(0);
		expect((await workspace.readText(".project/plan.md"))?.content).toBe("Newer plan from Brain");
		const release = await acquirePlanEvaluation(join(root, ".coleo"));
		expect(release).not.toBeNull();
		release?.();
	});

	it("refines unsaved text without writing to the workspace or importing tasks", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		await workspace.writeText(".project/plan.md", "# Saved revision");
		const response = await app.request("/api/project-setup/draft", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ mode: "refine", content: "# Unsaved goal" }),
		});
		expect(response.status).toBe(200);
		expect((await response.json()).draft).toContain("### Deliverables");
		expect((await workspace.readText(".project/plan.md"))?.content).toBe("# Saved revision");
		expect(db.query("SELECT COUNT(*) AS n FROM tasks").get()).toEqual({ n: 0 });
	});

	it("lists, reads, and saves the configured runtime independently of the project and checkout", async () => {
		const environment = { ...process.env };
		const project = new LocalWorkspaceAccess(join(root, "ge"));
		const runtime = new LocalWorkspaceAccess(join(root, "runtime"));
		try {
			process.env.COLEO_PROJECT_DIR = project.root;
			process.env.COLEO_DIR = runtime.root;
			delete process.env.COLEO_REMOTE_ARMS_ONLY;
			await project.writeText("project.md", "GE project");
			await project.writeText(".coleo/arms/example.toml", "wrong project copy");
			await project.writeText(".coleo/foreign.md", "must not appear");
			await runtime.writeText("arms/example.toml", "configured runtime");
			await runtime.writeText("notes.md", "runtime notes");
			app.route("/configured", createProjectSetupRoutes());
			const status = await app.request("/configured");
			expect(status.status).toBe(200);
			const listing = await status.json();
			expect(listing.projectTree).toContain("project.md");
			expect(listing.projectTree).toContain(".coleo/notes.md");
			expect(listing.projectTree).not.toContain(".coleo/foreign.md");
			for (const [path, content] of [["project.md", "GE project"], [".coleo/arms/example.toml", "configured runtime"]]) {
				const response = await app.request(`/configured/file?path=${path}`);
				expect(response.status).toBe(200);
				const { file } = await response.json();
				expect(file.content).toBe(content);
				const save = await app.request("/configured/file", {
					method: "PUT", headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ path, content: `${content} edited`, expectedHash: file.contentHash, kind: "document" }),
				});
				expect(save.status).toBe(200);
				expect((await save.json()).file.path).toBe(path);
			}
			expect((await runtime.readText("arms/example.toml"))?.content).toBe("configured runtime edited");
			expect((await project.readText(".coleo/arms/example.toml"))?.content).toBe("wrong project copy");
		} finally { process.env = environment; }
	});

	it("does not prepare or regenerate while the Brain owns evaluation", async () => {
		const release = await acquirePlanEvaluation(join(root, ".coleo"));
		try {
			for (const [path, body] of [
				["prepare", { sourcePath: ".project/plan.md", content: "Plan", expectedHash: null }],
				["task-changes", { revision: "snapshot", replace: true, addMissing: false, retireIds: [] }],
			] as const) {
				const response = await app.request(`/api/project-setup/${path}`, {
					method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
				});
				expect(response.status).toBe(409);
				expect(await response.text()).toMatch(/plan (evaluation|check) is running/);
			}
			expect(formatterCalls).toBe(0);
		} finally { release?.(); }
	});

	it("does not overwrite a destination edited during preparation from another source file", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		await workspace.writeText(".project/plan.md", "Existing canonical plan");
		formatterEffect = async () => { await workspace.writeText(".project/plan.md", "External edit during evaluation"); };
		const response = await app.request("/api/project-setup/prepare", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ sourcePath: ".project/brief.md", content: "Build the first release", expectedHash: null }),
		});
		expect(response.status).toBe(400);
		expect(formatterCalls).toBe(1);
		expect((await workspace.readText(".project/plan.md"))?.content).toBe("External edit during evaluation");
	});

	it("returns formatter diagnostics when prepare uses structured fallback", async () => {
		formatterError = "Plan formatter returned 500: model capacity exhausted";
		const response = await app.request("http://localhost/api/project-setup/prepare", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				sourcePath: ".project/plan.md",
				content: "# Project Plan\n\nShip the first release.\n",
				expectedHash: null,
			}),
		});
		const body = await response.json() as { formatterError?: string };

		expect(response.status).toBe(200);
		expect(body.formatterError).toBe("Plan formatter returned 500: model capacity exhausted");
	});

	afterEach(async () => {
		db.close();
		await rm(root, { recursive: true, force: true });
	});

	it("opens the local configuration without contacting an unavailable checkout", async () => {
		const read = spyOn(workspace, "readText").mockRejectedValue(new Error("Arm Host unavailable"));
		const scan = spyOn(workspace, "scan").mockRejectedValue(new Error("scan timed out"));
		const git = spyOn(workspace, "gitFiles").mockRejectedValue(new Error("git timed out"));
		await mkdir(join(root, ".coleo"), { recursive: true });
		await writeFile(join(root, ".coleo/config.toml"), "[brain]");

		const config = await app.request("/api/project-setup/config");
		expect(config.status).toBe(200);
		const { projectTree } = await config.json() as { projectTree: string[] };
		expect(projectTree).toContain(".coleo/config.toml");
		expect(projectTree.some(path => path.startsWith(".coleo/src/brain/templates/"))).toBe(true);
		expect(projectTree.every(path => path.startsWith(".coleo/"))).toBe(true);
		const response = await app.request("/api/project-setup/file?path=.coleo/config.toml");
		expect(await response.json()).toMatchObject({ file: { content: "[brain]" } });
		expect(read).not.toHaveBeenCalled();
		expect(scan).not.toHaveBeenCalled();
		expect(git).not.toHaveBeenCalled();
	});

	it("reads only the canonical plan on startup, including a fresh clone with no plan", async () => {
		const scan = spyOn(workspace, "scan").mockRejectedValue(new Error("scan timed out"));
		const git = spyOn(workspace, "gitFiles").mockRejectedValue(new Error("git timed out"));
		const read = spyOn(workspace, "readText");
		const plan = async () => (await app.request("/api/project-setup/plan")).json();
		const required = async () => (await app.request("/api/project-setup/required")).json();
		expect(await plan()).toMatchObject({ canonicalPlan: null, defaultContent: expect.stringContaining("# Project Plan") });
		expect(read).toHaveBeenCalledTimes(1);
		expect(await required()).toEqual({ required: true });
		await mkdir(join(root, ".project"));
		const content = "# Plan\n## Phase 1: Launch\n### Deliverables\n- [ ] Ship the app\n";
		await writeFile(join(root, ".project/plan.md"), content);
		expect(await plan()).toMatchObject({ canonicalPlan: { content } });
		expect(await required()).toEqual({ required: false });
		expect(scan).not.toHaveBeenCalled();
		expect(git).not.toHaveBeenCalled();
	});

	it("lists project paths and recent metadata without returning document bodies or runtime files", async () => {
		await mkdir(join(root, ".project"));
		await writeFile(join(root, ".project/notes.md"), "Notes");
		spyOn(workspace, "gitFiles").mockResolvedValue(["README.md", ".coleo/config.toml"]);
		const response = await app.request("/api/project-setup/documents");
		const body = await response.json() as { projectTree: string[]; projectDocuments: object[] };
		expect(body.projectTree).toEqual([".project/notes.md", "README.md"]);
		expect(body.projectDocuments[0]).toMatchObject({ path: ".project/notes.md", recentlyChanged: true });
		expect(body.projectDocuments[0]).not.toHaveProperty("content");
	});

	it("reports candidate files for an empty project", async () => {
		await mkdir(join(root, "docs"), { recursive: true });
		await writeFile(join(root, "docs", "project-plan.md"), "# Project Plan\n\n## Goals\n- Ship the app\n");

		const response = await app.request("http://localhost/api/project-setup");
		const body = await response.json() as { required: boolean; candidates: Array<{ path: string }> };

		expect(response.status).toBe(200);
		expect(body.required).toBe(true);
		expect(body.candidates[0]?.path).toBe("docs/project-plan.md");
	});

	it("lists the complete project document tree with modification metadata", async () => {
		await mkdir(join(root, ".project", "acceptance"), { recursive: true });
		await writeFile(join(root, ".project", "README.md"), "# Overview\n");
		await writeFile(join(root, ".project", "acceptance", "phase-1.md"), "# Acceptance\n");

		const response = await app.request("http://localhost/api/project-setup");
		const body = await response.json() as {
			projectDocuments: Array<{ path: string; modifiedAt: string; recentlyChanged: boolean }>;
		};

		expect(response.status).toBe(200);
		expect(body.projectDocuments.map((document) => document.path)).toEqual([
			".project/acceptance/phase-1.md",
			".project/README.md",
		]);
		expect(body.projectDocuments.every((document) => document.modifiedAt && document.recentlyChanged)).toBe(true);
	});

	it("returns the full checkout tree including dotfiles but excluding .git and node_modules", async () => {
		await mkdir(join(root, "src"), { recursive: true });
		await mkdir(join(root, ".project"), { recursive: true });
		await mkdir(join(root, "node_modules", "pkg"), { recursive: true });
		await writeFile(join(root, ".env"), "SECRET=1\n");
		await writeFile(join(root, "src", "index.ts"), "export {};\n");
		await writeFile(join(root, ".project", "plan.md"), "# Plan\n");
		await writeFile(join(root, "node_modules", "pkg", "index.js"), "module.exports = {};\n");

		const response = await app.request("http://localhost/api/project-setup");
		const body = await response.json() as { projectTree: string[] };
		const paths = body.projectTree;

		expect(response.status).toBe(200);
		expect(paths).toContain(".env");
		expect(paths).toContain("src/index.ts");
		expect(paths).toContain(".project/plan.md");
		expect(paths.some((path) => path.startsWith(".git/"))).toBe(false);
		expect(paths.some((path) => path.startsWith("node_modules/"))).toBe(false);
	});

	it("lists and opens generated toolbar snapshots as read-only Coleo files", async () => {
		const coleoDir = join(root, ".coleo");
		await materializeWorkbenchToolbarTemplates(coleoDir, "local", {});
		const inboxPath = getWorkbenchToolbarProjectionPaths("local")
			.find((path) => path.endsWith("/inbox.json"))!;

		const statusResponse = await app.request("http://localhost/api/project-setup");
		const status = await statusResponse.json() as { projectTree: string[] };
		expect(status.projectTree).toContain(inboxPath);

		const readResponse = await app.request(
			`http://localhost/api/project-setup/file?path=${encodeURIComponent(inboxPath)}`,
		);
		const readBody = await readResponse.json() as {
			file: { path: string; content: string; readOnly: boolean };
		};
		expect(readResponse.status).toBe(200);
		expect(readBody.file).toMatchObject({ path: inboxPath, readOnly: true });
		expect(JSON.parse(readBody.file.content)).toMatchObject({ id: "inbox" });

		const saveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "document", path: inboxPath, content: "{}\n" }),
		});
		expect(saveResponse.status).toBe(400);
		expect(await saveResponse.text()).toContain("read-only");
	});

	it("reads and edits markdown, text, TOML, and Jinja files in the checkout", async () => {
		await mkdir(join(root, "notes"), { recursive: true });
		await writeFile(join(root, "notes", "design.txt"), "original\n");
		await writeFile(join(root, "config.toml"), "enabled = false\n");
		await writeFile(join(root, "prompt.jinja"), "Hello {{ name }}\n");
		await writeFile(join(root, "src.ts"), "export {};\n");

		const readResponse = await app.request("http://localhost/api/project-setup/file?path=notes/design.txt");
		const readBody = await readResponse.json() as { file: { content: string; contentHash: string } };
		expect(readResponse.status).toBe(200);
		expect(readBody.file.content).toBe("original\n");

		const saveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "document",
				path: "notes/design.txt",
				content: "updated\n",
				expectedHash: readBody.file.contentHash,
			}),
		});
		expect(saveResponse.status).toBe(200);
		expect(await readFile(join(root, "notes", "design.txt"), "utf-8")).toBe("updated\n");

		const tomlReadResponse = await app.request("http://localhost/api/project-setup/file?path=config.toml");
		const tomlReadBody = await tomlReadResponse.json() as { file: { content: string; contentHash: string } };
		expect(tomlReadResponse.status).toBe(200);
		expect(tomlReadBody.file.content).toBe("enabled = false\n");

		const tomlSaveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "document",
				path: "config.toml",
				content: "enabled = true\n",
				expectedHash: tomlReadBody.file.contentHash,
			}),
		});
		expect(tomlSaveResponse.status).toBe(200);
		expect(await readFile(join(root, "config.toml"), "utf-8")).toBe("enabled = true\n");

		const jinjaReadResponse = await app.request("http://localhost/api/project-setup/file?path=prompt.jinja");
		const jinjaReadBody = await jinjaReadResponse.json() as { file: { content: string; contentHash: string } };
		expect(jinjaReadResponse.status).toBe(200);
		expect(jinjaReadBody.file.content).toBe("Hello {{ name }}\n");

		const jinjaSaveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "document",
				path: "prompt.jinja",
				content: "Hello {{ agent.name }}\n",
				expectedHash: jinjaReadBody.file.contentHash,
			}),
		});
		expect(jinjaSaveResponse.status).toBe(200);
		expect(await readFile(join(root, "prompt.jinja"), "utf-8")).toBe("Hello {{ agent.name }}\n");

		const rejectedRead = await app.request("http://localhost/api/project-setup/file?path=src.ts");
		expect(rejectedRead.status).toBe(400);

		const missingRead = await app.request("http://localhost/api/project-setup/file?path=notes/missing.md");
		expect(missingRead.status).toBe(404);

		const rejectedWrite = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ kind: "document", path: "src.ts", content: "export {};\n" }),
		});
		expect(rejectedWrite.status).toBe(400);
	});

	it("lists and edits Arm templates separately from project plans", async () => {		await mkdir(join(root, ".coleo", "templates"), { recursive: true });
		await writeFile(join(root, ".coleo", "templates", "reviewer.yml"), "arm:\n  name: reviewer\n");

		const statusResponse = await app.request("http://localhost/api/project-setup");
		const status = await statusResponse.json() as {
			templateFiles: Array<{ path: string; content: string; contentHash: string; format: string }>;
		};
		const reviewer = status.templateFiles.find((file) => file.path === ".coleo/templates/reviewer.yml");
		expect(reviewer?.format).toBe("yaml");

		const saveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "template",
				path: ".coleo/templates/reviewer.yml",
				content: "arm:\n  name: careful-reviewer\n",
				expectedHash: reviewer?.contentHash,
			}),
		});
		const saved = await saveResponse.json() as { file: { content: string } };
		expect(saveResponse.status).toBe(200);
		expect(saved.file.content).toContain("careful-reviewer");
	});

	it("seeds, lists, and edits packaged Brain prompt templates", async () => {
		const statusResponse = await app.request("http://localhost/api/project-setup");
		const status = await statusResponse.json() as {
			templateFiles: Array<{ path: string; content: string; contentHash: string; format: string }>;
		};
		const prompt = status.templateFiles.find(
			(file) => file.path === ".coleo/src/brain/templates/arm-prompt-complete-task.jinja",
		);

		expect(statusResponse.status).toBe(200);
		expect(prompt?.format).toBe("jinja");
		expect(prompt?.content.length).toBeGreaterThan(0);

		const editedContent = `${prompt?.content ?? ""}\n{# Customized from setup #}\n`;
		const saveResponse = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				kind: "template",
				path: prompt?.path,
				content: editedContent,
				expectedHash: prompt?.contentHash,
			}),
		});
		const saved = await saveResponse.json() as { file: { format: string; content: string } };

		expect(saveResponse.status).toBe(200);
		expect(saved.file.format).toBe("jinja");
		expect(saved.file.content).toBe(editedContent);
		expect(await readFile(join(root, ".coleo", "src", "brain", "templates", "arm-prompt-complete-task.jinja"), "utf-8"))
			.toBe(editedContent);
	});

	it("preserves verbose context, adds checklist items, and leaves import to the Brain", async () => {
		const verbosePlan = `# Project Plan

We are building the first release for small engineering teams. It must preserve
their existing workflow and ship with clear operational documentation.
`;
		const response = await app.request("http://localhost/api/project-setup/prepare", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				sourcePath: ".project/plan.md",
				content: verbosePlan,
				expectedHash: null,
			}),
		});
		const body = await response.json() as {
			taskCount: number;
			canonicalPlan: { content: string; contentHash: string };
		};

		expect(response.status).toBe(200);
		expect(body.taskCount).toBe(1);
		expect(body.canonicalPlan.content).toContain(verbosePlan.trimEnd());
		expect(body.canonicalPlan.content).toContain("- [ ] Build the first release");
		expect(await readFile(join(root, ".project", "plan.md"), "utf-8")).toBe(body.canonicalPlan.content);
		expect((db.query("SELECT COUNT(*) AS count FROM tasks").get() as { count: number }).count).toBe(0);

		const repeatedResponse = await app.request("http://localhost/api/project-setup/prepare", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				sourcePath: ".project/plan.md",
				content: verbosePlan,
				expectedHash: body.canonicalPlan.contentHash,
			}),
		});
		const repeated = await repeatedResponse.json() as { taskCount: number };
		expect(repeatedResponse.status).toBe(200);
		expect(repeated.taskCount).toBe(1);
		expect((db.query("SELECT COUNT(*) AS count FROM tasks").get() as { count: number }).count).toBe(0);
	});

	it("rejects writes outside the plan directories", async () => {
		const response = await app.request("http://localhost/api/project-setup/file", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ path: "src/index.ts", content: "nope" }),
		});

		expect(response.status).toBe(400);
	});

	it("refuses destructive requests from clients without a preview", async () => {
		const response = await app.request("http://localhost/api/project-setup/regenerate-tasks", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ explanation: "" }),
		});

		expect(response.status).toBe(409);
	});

	it("persists an actionable model-access issue when plan evaluation runs out of credits", async () => {
		const issue = detectBrainModelAccessIssue(
			429,
			'{"error":{"message":"You have no credits remaining. Add credits to continue."}}',
			"openai",
		);
		expect(issue).not.toBeNull();
		if (!issue) return;

		const blockedApp = new Hono<{ Variables: { db: Database } }>();
		blockedApp.use("*", async (c, next) => {
			c.set("db", db);
			await next();
		});
		blockedApp.onError((error, c) => formatErrorResponse(c, error));
		blockedApp.route("/api/project-setup", createProjectSetupRoutes({
			workspace: new LocalWorkspaceAccess(root),
			coleoDir: join(root, ".coleo"),
			formatter: async () => {
				throw new BrainModelAccessError(issue);
			},
		}));

		const response = await blockedApp.request("http://localhost/api/project-setup/prepare", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				sourcePath: ".project/plan.md",
				content: "# Project Plan\n\nBuild the product.\n",
				expectedHash: null,
			}),
		});
		const body = await response.json() as { error: string };
		const row = db.query(`
			SELECT healthy, error
			FROM infrastructure_health
			WHERE component = 'brain_model_api'
		`).get() as { healthy: number; error: string | null } | null;

		expect(response.status).toBe(400);
		expect(body.error).toContain("out of API credits");
		expect(body.error).toContain("platform.openai.com");
		expect(row?.healthy).toBe(0);
		expect(parseBrainModelAccessIssue(row?.error)).toMatchObject({
			code: "insufficient_credits",
			provider: "openai",
		});
	});

	async function approveAndPreview(linkedPaths: string[] = []) {
		const files = await Promise.all([".project/plan.md", ...linkedPaths].map(async path => {
			const fileHash = createHash("sha256").update(await readFile(join(root, path))).digest("hex");
			return `${path}\0${fileHash}`;
		}));
		const hash = createHash("sha256").update(files.join("\0")).digest("hex");
		const saved = await updateInfrastructureHealth(db, [{ component: "brain_planning_gate", healthy: true }], { hash, addedIds: [] });
		expect(saved.success).toBe(true);
		const response = await app.request("/api/project-setup/task-changes");
		expect(response.status).toBe(200);
		return await response.json();
	}

	function applyPreview(revision: string, replace = true, retireIds: string[] = [], addMissing = false) {
		return app.request("/api/project-setup/task-changes", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ revision, replace, addMissing, retireIds }),
		});
	}

	it("rebuilds from the accepted text and preserves completed tasks", async () => {
		const canonicalPlan = `# Project Plan

## Phase 1: Launch

Replace the duplicated queue with broader work units that preserve launch context.

### Deliverables

- [ ] Build the replacement queue
- [ ] Verify the replacement queue
`;
		await mkdir(join(root, ".project"), { recursive: true });
		await writeFile(join(root, ".project", "plan.md"), canonicalPlan);
		const now = new Date().toISOString();
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at)
			 VALUES ('completed-task', 'Keep me', '', 'completed', 'normal', 'manual', ?, ?)`,
			[now, now],
		);
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at)
			 VALUES ('stale-task', 'Delete me', '', 'pending', 'normal', 'manual', ?, ?)`,
			[now, now],
		);
		db.run(
			`INSERT INTO arms (id, status, current_task_id, current_task_subject)
			 VALUES ('idle-arm', 'idle', 'stale-task', 'Delete me')`,
		);
		db.run(
			`INSERT INTO arm_state_machine (arm_id, state, current_task_id, current_task_subject)
			 VALUES ('idle-arm', 'idle', 'stale-task', 'Delete me')`,
		);

		const preview = await approveAndPreview();
		expect(preview).toMatchObject({ deleteCount: 1, rebuildCount: 2, preserveCount: 1 });
		const response = await applyPreview(preview.revision);
		const body = await response.json() as { deletedCount: number; createdCount: number };
		const tasks = db
			.query("SELECT subject, description, status, metadata FROM tasks ORDER BY subject")
			.all() as Array<{ subject: string; description: string; status: string; metadata: string }>;

		expect(response.status).toBe(200);
		expect(body.deletedCount).toBe(1);
		expect(body.createdCount).toBe(2);
		expect(formatterCalls).toBe(0);
		expect(await readFile(join(root, ".project/plan.md"), "utf8")).toBe(canonicalPlan);
		expect(tasks.map((task) => task.subject)).toEqual([
			"Build the replacement queue",
			"Keep me",
			"Verify the replacement queue",
		]);
		expect(tasks.find((task) => task.subject === "Keep me")?.status).toBe("completed");
		expect(tasks.find((task) => task.subject === "Build the replacement queue")?.description)
			.toContain("Plan phase: Phase 1: Launch.");
		expect(tasks.find((task) => task.subject === "Build the replacement queue")?.description)
			.toContain("preserve launch context");
		expect(db.query("SELECT current_task_id, current_task_subject FROM arms WHERE id = 'idle-arm'").get())
			.toEqual({ current_task_id: null, current_task_subject: null });
		expect(db.query("SELECT current_task_id, current_task_subject FROM arm_state_machine WHERE arm_id = 'idle-arm'").get())
			.toEqual({ current_task_id: null, current_task_subject: null });
	});

	it("refuses to regenerate while an arm is working on a deletable task", async () => {
		await mkdir(join(root, ".project"), { recursive: true });
		await writeFile(
			join(root, ".project", "plan.md"),
			"# Project Plan\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] Build the replacement queue\n",
		);
		const now = new Date().toISOString();
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at)
			 VALUES ('active-task', 'Active work', '', 'in_progress', 'normal', 'manual', ?, ?)`,
			[now, now],
		);
		db.run(
			`INSERT INTO arms (id, status, current_task_id, current_task_subject)
			 VALUES ('active-arm', 'busy', 'active-task', 'Active work')`,
		);

		const preview = await approveAndPreview();
		expect(preview.active[0].id).toBe("active-task");
		const response = await applyPreview(preview.revision);
		expect(response.status).toBe(409);
		expect(await response.text()).toContain("release active work");
		expect((db.query("SELECT COUNT(*) AS count FROM tasks").get() as { count: number }).count).toBe(1);
	});

	it("refuses to regenerate while a disconnected arm retains active work", async () => {
		await mkdir(join(root, ".project"), { recursive: true });
		await writeFile(
			join(root, ".project", "plan.md"),
			"# Project Plan\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] Build the replacement queue\n",
		);
		const now = new Date().toISOString();
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at)
			 VALUES ('disconnected-task', 'Disconnected work', '', 'in_progress', 'normal', 'manual', ?, ?)`,
			[now, now],
		);
		db.run(
			`INSERT INTO arms (id, status, current_task_id, current_task_subject)
			 VALUES ('disconnected-arm', 'error', 'disconnected-task', 'Disconnected work')`,
		);
		db.run(
			`INSERT INTO arm_state_machine (arm_id, state, current_task_id, current_task_subject)
			 VALUES ('disconnected-arm', 'disconnected', 'disconnected-task', 'Disconnected work')`,
		);

		const response = await applyPreview((await approveAndPreview()).revision);
		expect(response.status).toBe(409);
		expect(await response.text()).toContain("release active work");
		expect(db.query("SELECT status FROM tasks WHERE id = 'disconnected-task'").get())
			.toEqual({ status: "in_progress" });
	});

	it("refuses to delete work claimed after preview", async () => {
		await mkdir(join(root, ".project"), { recursive: true });
		await writeFile(
			join(root, ".project", "plan.md"),
			"# Project Plan\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] Build the replacement queue\n",
		);
		const now = new Date().toISOString();
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at)
			 VALUES ('claimed-during-format', 'Claimed work', '', 'pending', 'normal', 'manual', ?, ?)`,
			[now, now],
		);

		const preview = await approveAndPreview();
		db.run("UPDATE tasks SET status = 'in_progress', assigned_to = 'late-arm' WHERE id = 'claimed-during-format'");
		const response = await applyPreview(preview.revision);
		expect(response.status).toBe(409);
		expect(await response.text()).toContain("queue changed");
		expect(db.query("SELECT status, assigned_to FROM tasks WHERE id = 'claimed-during-format'").get())
			.toEqual({ status: "in_progress", assigned_to: "late-arm" });
	});

	it("does not recreate completed work after the formatter moves it to another phase", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		await mkdir(join(root, ".project"), { recursive: true });
		const completedPlan = "# Project Plan\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] Keep the completed queue migration\n";
		const regeneratedPlan = "# Project Plan\n\n## Phase 2: Polish\n\n### Deliverables\n\n- [ ] Keep the completed queue migration\n";
		await writeFile(
			join(root, ".project", "plan.md"),
			completedPlan,
		);
		const parsed = await parsePlanFile(".project/plan.md", workspace);
		const completedTask = parsed.tasks[0]!;
		await writeFile(join(root, ".project", "plan.md"), regeneratedPlan);
		const regeneratedTask = (await parsePlanFile(".project/plan.md", workspace)).tasks[0]!;
		expect(regeneratedTask.id).not.toBe(completedTask.id);
		const now = new Date().toISOString();
		db.run(
			`INSERT INTO tasks (id, subject, description, status, priority, source_type, created_at, updated_at, completed_at)
			 VALUES (?, ?, '', 'completed', 'normal', 'plan', ?, ?, ?)`,
			[completedTask.id, completedTask.subject, now, now, now],
		);

		const response = await applyPreview((await approveAndPreview()).revision);
		const body = await response.json() as { createdCount: number; preservedCompletedCount: number };

		expect(response.status).toBe(200);
		expect(body.createdCount).toBe(0);
		expect(body.preservedCompletedCount).toBe(1);
		expect((db.query("SELECT COUNT(*) AS count FROM tasks").get() as { count: number }).count).toBe(1);
	});

	it("assigns distinct IDs when different plan tasks share the same ID prefix", async () => {
		const sharedPrefix = "Implement the complete regeneration workflow with safeguards ";
		await mkdir(join(root, ".project"), { recursive: true });
		await writeFile(
			join(root, ".project", "plan.md"),
			`# Project Plan\n\n## Phase 1: Launch\n\n### Deliverables\n\n- [ ] ${sharedPrefix}for the API\n- [ ] ${sharedPrefix}for the web UI\n`,
		);

		const response = await applyPreview((await approveAndPreview()).revision);
		const body = await response.json() as { createdCount: number };
		const ids = db.query("SELECT id FROM tasks ORDER BY subject").all() as Array<{ id: string }>;

		expect(response.status).toBe(200);
		expect(body.createdCount).toBe(2);
		expect(new Set(ids.map((task) => task.id)).size).toBe(2);
	});

	it("adds missing work and retires only selected omissions without modifying the plan", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		const text = "## Phase 1: Study\n### Deliverables\n- [ ] Recruit participants\n";
		await workspace.writeText(".project/plan.md", text);
		expect((await app.request("/api/project-setup/task-changes")).status).toBe(409);
		for (const id of ["keep", "retire"]) db.run(`INSERT INTO tasks
			(id,subject,description,status,priority,source_type,created_at,updated_at) VALUES (?,?,'','pending','normal','manual','','')`, [id, id]);
		const preview = await approveAndPreview();
		expect(preview.omitted.map((t: { id: string }) => t.id)).toEqual(["keep", "retire"]);
		expect((await applyPreview(preview.revision, false, ["keep", "unknown"])).status).toBe(409);
		expect((await applyPreview(preview.revision, false, ["retire"], true)).status).toBe(200);
		expect(db.query("SELECT status FROM tasks WHERE id = 'keep'").get()).toEqual({ status: "pending" });
		expect(db.query("SELECT status FROM tasks WHERE id = 'retire'").get()).toEqual({ status: "cancelled" });
		const next = await (await app.request("/api/project-setup/task-changes")).json();
		expect(next.matching[0].subject).toBe("Recruit participants");
		expect(next.missing).toHaveLength(0);
		expect((await workspace.readText(".project/plan.md"))?.content).toBe(text);
		await workspace.writeText(".project/plan.md", `${text}\nNew direction`);
		expect((await applyPreview(next.revision)).status).toBe(409);
	});

	it("matches repeated deliverables across linked documents on the next review", async () => {
		const workspace = new LocalWorkspaceAccess(root);
		const phase = "## Phase 1: Launch\n### Deliverables\n";
		const item = "- [ ] Verify the release\n";
		await workspace.writeText(".project/plan.md", `[Release checklist](release.md)\n\n${phase}${item}`);
		await workspace.writeText(".project/release.md", phase + item.repeat(2));

		const before = await approveAndPreview([".project/release.md"]);
		expect(before.missing).toHaveLength(3);
		const first = await applyPreview(before.revision, false, [], true);
		expect(await first.json()).toMatchObject({ createdCount: 3 });

		const after = await (await app.request("/api/project-setup/task-changes")).json();
		expect(after.matching).toHaveLength(3);
		expect(after.missing).toEqual([]);
		expect(after.omitted).toEqual([]);
		const retry = await applyPreview(after.revision, false, [], true);
		expect(await retry.json()).toMatchObject({ createdCount: 0 });
	});
});
