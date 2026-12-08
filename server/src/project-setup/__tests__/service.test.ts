import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	discoverProjectPlans,
	collectPlanWorkspaceContext,
	formatPlanWithConfiguredModel,
	validatePlanForExecution,
	formatPlanWithoutModel,
	listProjectPlanDocuments,
	preservesPlanContext,
	renderPlanEvaluationPrompt,
	validateEditablePlanPath,
	validateEditableTemplatePath,
} from "../service";
import { parsePlanFile } from "../../brain/plan-parser";
import { LocalWorkspaceAccess } from "../../workspace";
import { BrainTemplateManager } from "../../brain/template-manager";
import type { WorkspaceAccess } from "../../workspace";

describe("project setup service", () => {
	let root: string;

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "coleo-project-setup-"));
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it("ranks likely plan files without treating ordinary docs as plans", async () => {
		await mkdir(join(root, "docs"), { recursive: true });
		await writeFile(join(root, "docs", "roadmap.md"), "# Roadmap\n\n## Milestones\n- [ ] Ship authentication\n");
		await writeFile(join(root, "docs", "api.md"), "# API\n\nGET /health returns 200.\n");

		const candidates = await discoverProjectPlans(new LocalWorkspaceAccess(root));

		expect(candidates.map((candidate) => candidate.path)).toEqual(["docs/roadmap.md"]);
		expect(candidates[0]?.reasons).toContain("plan-like filename");
	});

	it("lists all bounded .project documents with recent-change metadata", async () => {
		await mkdir(join(root, ".project", "decisions"), { recursive: true });
		await writeFile(join(root, ".project", "README.md"), "# Project\n");
		await writeFile(join(root, ".project", "decisions", "001-use-bun.md"), "# Decision\n");
		await utimes(join(root, ".project", "README.md"), new Date("2020-01-01"), new Date("2020-01-01"));
		await writeFile(join(root, ".project", "notes.json"), "{}");

		const documents = await listProjectPlanDocuments(new LocalWorkspaceAccess(root));

		expect(documents.map((document) => document.path)).toEqual([
			".project/decisions/001-use-bun.md",
			".project/README.md",
		]);
		expect(documents.find((document) => document.path === ".project/decisions/001-use-bun.md")?.recentlyChanged).toBe(true);
		expect(documents.find((document) => document.path === ".project/README.md")?.recentlyChanged).toBe(false);
	});

	it("preserves prose and adds checklist items without a model", () => {
		const source = "# Product brief\n\nThis context must remain in the plan.\n\n## Requirements\n- Support team accounts\n- Add an audit log\n";
		const plan = formatPlanWithoutModel(
			source,
			"docs/brief.md",
		);

		expect(plan).toContain("This context must remain in the plan.");
		expect(plan).toContain("## Phase 1: Initial Project Work");
		expect(plan).toContain("### Deliverables");
		expect(plan).toContain("- [ ] Support team accounts");
		expect(plan).toContain("- [ ] Add an audit log");
	});

	it("uses the project's saved Codex login for plan preparation and readiness even with an API key present", async () => {
		const originalPath = process.env.PATH;
		const request = spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected HTTP request"));
		const source = "# Plan\n\n## Phase 1: Foundation\n\n### Deliverables\n- [ ] Ship accounts\n";
		const cli = join(root, "codex");
		try {
			await writeFile(join(root, "config.toml"), '[brain]\ninbox_model_provider = "codex-cli"\napi_key = "test-metered-key"\n');
			const templates = new BrainTemplateManager(root, () => {});
			await templates.ensureTemplatesExist();
			await writeFile(cli, `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "login") { console.log("Logged in using ChatGPT"); process.exit(0); }
const input = await Bun.stdin.text();
if (!input.includes("Ship accounts") || process.env.OPENAI_API_KEY || process.env.COLEO_BRAIN_API_KEY) process.exit(1);
const verdict = args.some(arg => arg.includes("readiness-test"));
await Bun.write(args[args.indexOf("--output-last-message") + 1], verdict ? '{"ready":true,"blockers":[]}' : ${JSON.stringify(source)});
`, { mode: 0o700 });
			await writeFile(join(root, "src/brain/templates/plan-readiness-system-prompt.jinja"), "readiness-test: return a JSON verdict.");
			process.env.PATH = root + ":" + originalPath;
			const args: Parameters<typeof formatPlanWithConfiguredModel> = [source, ".project/plan.md", undefined, { gitStatus: "", files: [] }, templates];
			expect(await formatPlanWithConfiguredModel(...args)).toMatchObject({ mode: "ai", content: source });
			expect(await validatePlanForExecution(...args)).toMatchObject({ mode: "ai", content: source });
			await writeFile(cli, '#!/bin/sh\necho "Logged in using an API key" >&2\n');
			expect((await formatPlanWithConfiguredModel(...args)).formatterError).toContain("requires a ChatGPT login");
			expect(request).not.toHaveBeenCalled();
		} finally {
			request.mockRestore();
			if (originalPath === undefined) delete process.env.PATH;
			else process.env.PATH = originalPath;
		}
	});

	it("fills the remaining phases in one request and preserves completed tasks and original Markdown", async () => {
		const source = [
			"# Plan", "Keep [the decision](decisions.md) and use existing tokens.",
			"## Phase 1: Foundation", "### Deliverables", "- [x] Publish tokens <!--octopai:abc123-->",
			"## Phase 2: Contracts", "Keep the Vue slots.", "## Phase 3: Components", "### Tasks",
			"### Acceptance", "Keyboard access is required.", "## Notes", "Keep this appendix.",
		].join("\r\n");
		const phases = [
			{ heading: "Phase 2: Contracts", tasks: ["Define component slots"] },
			{ heading: "Phase 3: Components", tasks: ["Implement the component", "Verify keyboard access"] },
		];
		let answer = { phases };
		const request = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (_url: RequestInfo | URL, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body));
			expect(body.response_format.json_schema.name).toBe("phase_deliverables");
			expect(body.messages[1].content).toContain("Publish tokens");
			return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
		}, { preconnect: fetch.preconnect }));
		try {
			await writeFile(join(root, "config.toml"), '[brain]\napi_key = "test-key"\n');
			const templates = new BrainTemplateManager(root, () => {});
			const prepare = () => formatPlanWithConfiguredModel(source, ".project/plan.md", undefined, undefined, templates);
			const result = await prepare();
			expect(request).toHaveBeenCalledTimes(1);
			expect(result.mode).toBe("ai");
			expect(result.content).toBe(source
				.replace("## Phase 3:", "\r\n### Deliverables\r\n\r\n- [ ] Define component slots\r\n\r\n## Phase 3:")
				.replace("### Acceptance", "\r\n- [ ] Implement the component\r\n- [ ] Verify keyboard access\r\n\r\n### Acceptance"));
			const path = join(root, "plan.md");
			await writeFile(path, result.content);
			const { tasks } = await parsePlanFile(path);
			expect(tasks.map(t => [t.phase, t.status])).toEqual([
				["Phase 1: Foundation", "completed"], ["Phase 2: Contracts", "pending"],
				["Phase 3: Components", "pending"], ["Phase 3: Components", "pending"],
			]);
			expect(tasks[0]?.planLineUid).toBe("abc123");
			for (const invalid of [phases.slice(1), [...phases].reverse(), [phases[0]!, { ...phases[1]!, tasks: ["Task\n- [x] Done"] }]]) {
				answer = { phases: invalid };
				const rejected = await prepare();
				expect(rejected.mode).toBe("structured");
				expect(rejected.formatterError).toContain("deliverables");
				expect(rejected.content.trimEnd()).toBe(source);
			}
		} finally {
			request.mockRestore();
		}
	});

	it("includes the provider error detail when model formatting falls back", async () => {
		const templateDir = join(root, "src", "brain", "templates");
		await mkdir(templateDir, { recursive: true });
		await writeFile(join(templateDir, "plan-evaluation-system-prompt.jinja"), "Format the plan");
		await writeFile(join(templateDir, "plan-evaluation-user-prompt.jinja"), "{{ project_plan }}");
		const originalFetch = globalThis.fetch;
		const originalApiKey = process.env.COLEO_BRAIN_API_KEY;
		const originalBaseUrl = process.env.OPENAI_BASE_URL;
		process.env.COLEO_BRAIN_API_KEY = "test-key";
		process.env.OPENAI_BASE_URL = "https://formatter.test/v1";
		globalThis.fetch = (async () => new Response(
			JSON.stringify({ error: { message: "Model capacity exhausted for this request" } }),
			{ status: 500, statusText: "Internal Server Error" },
		)) as unknown as typeof fetch;

		try {
			const result = await formatPlanWithConfiguredModel(
				"# Product brief\n\nShip team accounts.\n",
				".project/plan.md",
				undefined,
				{ gitStatus: "", files: [] },
				new BrainTemplateManager(root, () => {}),
			);

			expect(result.mode).toBe("structured");
			expect(result.formatterError).toBe(
				"Plan formatter returned 500 Internal Server Error: Model capacity exhausted for this request",
			);
		} finally {
			globalThis.fetch = originalFetch;
			if (originalApiKey === undefined) delete process.env.COLEO_BRAIN_API_KEY;
			else process.env.COLEO_BRAIN_API_KEY = originalApiKey;
			if (originalBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
			else process.env.OPENAI_BASE_URL = originalBaseUrl;
		}
	});

	it("gives large plan rewrites a bounded longer deadline and reports timeouts in both formatter modes", async () => {
		const templateDir = join(root, "src", "brain", "templates");
		await mkdir(templateDir, { recursive: true });
		await writeFile(join(templateDir, "plan-evaluation-system-prompt.jinja"), "Format the plan");
		await writeFile(join(templateDir, "plan-evaluation-user-prompt.jinja"), "{{ project_plan }}");
		const originalFetch = globalThis.fetch;
		const originalApiKey = process.env.COLEO_BRAIN_API_KEY;
		process.env.COLEO_BRAIN_API_KEY = "test-key";
		const deadlines: number[] = [];
		const timeout = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
			deadlines.push(ms);
			return new AbortController().signal;
		});
		globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
			expect(init?.signal).toBeInstanceOf(AbortSignal);
			throw new DOMException("The operation timed out.", "TimeoutError");
		}) as unknown as typeof fetch;
		const templates = new BrainTemplateManager(root, () => {});
		const smallPlan = "# Plan\n\n## Phase 1: Foundation\n\n### Tasks\n- [ ] Ship accounts\n";
		const largePlan = smallPlan + "Preserve this context. ".repeat(5_000);
		try {
			const small = await formatPlanWithConfiguredModel(smallPlan, ".project/plan.md", undefined, undefined, templates);
			const large = await formatPlanWithConfiguredModel(largePlan, ".project/plan.md", undefined, undefined, templates);
			expect(large.content).toBe(largePlan.trimEnd() + "\n");
			expect(small.formatterError).toContain("Plan formatter timed out");
			expect(large.formatterError).toContain("The source plan was preserved");
			expect(deadlines[0]).toBeGreaterThan(120_000);
			expect(deadlines[1]).toBeGreaterThan(deadlines[0]!);
			expect(deadlines[1]).toBeLessThanOrEqual(900_000);
			await expect(formatPlanWithConfiguredModel(largePlan, ".project/plan.md", "Evaluate the plan", undefined, templates))
				.rejects.toThrow("Plan formatter timed out");
		} finally {
			timeout.mockRestore();
			globalThis.fetch = originalFetch;
			if (originalApiKey === undefined) delete process.env.COLEO_BRAIN_API_KEY;
			else process.env.COLEO_BRAIN_API_KEY = originalApiKey;
		}
	});

	it.each([
		{ verdict: '{"ready":true,"blockers":[]}', failure: null },
		{ verdict: '{"ready":false,"blockers":["Deploy precedes the required persistence decision"]}', failure: 'Plan validation failed: Deploy precedes the required persistence decision' },
		{ verdict: '{"ready":true,"blockers":["Unresolved prerequisite"]}', failure: 'inconsistent readiness verdict' },
		{ verdict: 'not JSON', failure: 'invalid JSON' },
	])("reviews readiness without rewriting the source: $verdict", async ({ verdict, failure }) => {
		const originalFetch = globalThis.fetch;
		const originalKey = process.env.COLEO_BRAIN_API_KEY;
		process.env.COLEO_BRAIN_API_KEY = "test-key";
		const source = "# Plan\n\n## Phase 1: Decisions\n\n### Tasks\n- [ ] Choose persistence before implementation\n\n" + "Preserve every requirement. ".repeat(1000);
		globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
			const request = JSON.parse(String(init?.body));
			expect(request.max_completion_tokens).toBe(4000);
			expect(request.response_format).toEqual({ type: "json_object" });
			expect(request.messages[0].content).toContain("read-only dispatch gate");
			return new Response(JSON.stringify({ choices: [{ message: { content: verdict }, finish_reason: "stop" }] }));
		}) as unknown as typeof fetch;
		try {
			const result = validatePlanForExecution(source, ".project/plan.md", undefined, { gitStatus: "", files: [] }, new BrainTemplateManager(root, () => {}));
			if (failure) await expect(result).rejects.toThrow(failure);
			else expect((await result).content).toBe(source);
		} finally {
			globalThis.fetch = originalFetch;
			if (originalKey === undefined) delete process.env.COLEO_BRAIN_API_KEY;
			else process.env.COLEO_BRAIN_API_KEY = originalKey;
		}
	});

	it("builds bounded planning context from git metadata without reading file contents", async () => {
		let readCount = 0;
		const workspace = {
			root,
			readText: async () => {
				readCount += 1;
				return null;
			},
			writeText: async () => {
				throw new Error("not used");
			},
			scan: async () => {
				throw new Error("not used");
			},
			gitStatus: async () => " M src/app.ts\n?? package.json\n?? node_modules/cache.bin\n?? a/b/c/d/e/f/g.ts\n",
			gitFiles: async () => ["src/index.ts", "dist/output.js"],
		} satisfies WorkspaceAccess;

		const context = await collectPlanWorkspaceContext(workspace);

		expect(context.gitStatus).toContain("?? package.json");
		expect(context.files).toEqual(["package.json", "src/app.ts", "src/index.ts"]);
		expect(readCount).toBe(0);
	});

	it("renders plan evaluation messages from user-customizable Jinja templates", async () => {
		const templateDir = join(root, "src", "brain", "templates");
		await mkdir(templateDir, { recursive: true });
		await writeFile(
			join(templateDir, "plan-evaluation-system-prompt.jinja"),
			"Custom planning policy",
		);
		await writeFile(
			join(templateDir, "plan-evaluation-user-prompt.jinja"),
			"{{ source_path }}|{{ git_status }}|{{ project_files }}|{{ project_plan }}",
		);

		const prompt = await renderPlanEvaluationPrompt(
			new BrainTemplateManager(root, () => {}),
			"# Complete plan",
			".project/plan.md",
			undefined,
			{ gitStatus: " M src/app.ts", files: ["package.json", "src/app.ts"] },
		);

		expect(prompt.system).toBe("Custom planning policy");
		expect(prompt.user).toBe(
			".project/plan.md| M src/app.ts|package.json\nsrc/app.ts|# Complete plan",
		);
	});

	it("detects formatter output that drops substantial project context", () => {
		const source = "The billing workflow must retain audit history, support regional taxes, and explain migration constraints.";
		expect(preservesPlanContext(source, `${source}\n\n- [ ] Implement billing`)).toBe(true);
		expect(preservesPlanContext(source, "- [ ] Implement billing")).toBe(false);
	});

	it("only allows editable plan paths in the configured project directories", () => {
		expect(validateEditablePlanPath("docs/plan.md")).toBe("docs/plan.md");
		expect(() => validateEditablePlanPath("../secrets.txt")).toThrow();
		expect(() => validateEditablePlanPath("src/index.ts")).toThrow();
	});

	it("only allows Arm templates and Brain prompt template paths", () => {
		expect(validateEditableTemplatePath(".coleo/templates/reviewer.yml")).toBe(".coleo/templates/reviewer.yml");
		expect(validateEditableTemplatePath(".coleo/arms/reviewer.toml")).toBe(".coleo/arms/reviewer.toml");
		expect(validateEditableTemplatePath(".coleo/src/brain/templates/initial-arm-prompt.jinja"))
			.toBe(".coleo/src/brain/templates/initial-arm-prompt.jinja");
		expect(() => validateEditableTemplatePath(".coleo/templates/reviewer.md")).toThrow();
		expect(() => validateEditableTemplatePath("../templates/reviewer.yml")).toThrow();
	});
});
