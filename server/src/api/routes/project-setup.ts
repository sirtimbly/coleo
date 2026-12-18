import { validateSwarmTemplate } from "../../brain/swarm/prompts";
import { acquirePlanEvaluation } from "../../project-setup/evaluation-lock";
import { nextSavedPlanRequest } from "../../project-setup/saved-plan-requests";
import { ingestCommand } from "../brain-command-ingress";
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import fg from "fast-glob";

import { parsePlanContent, parsePlanFile } from "../../brain/plan-parser";
import { applyPlanTasks, previewPlanTasks } from "../services/plan-task-review";
import { BrainTemplateManager } from "../../brain/template-manager";
import {
	getBrainModelAccessIssue,
	serializeBrainModelAccessIssue,
	type BrainModelAccessIssue,
} from "../../brain/model-access";
import {
	CANONICAL_PLAN_PATH,
	DEFAULT_ARM_TEMPLATE,
	DEFAULT_PLAN_TEMPLATE,
	collectPlanWorkspaceContext,
	discoverProjectPlans,
	draftPlanForNewGoal,
	formatPlanWithConfiguredModel,
	hasStructuredPlanTasks,
	listProjectDocumentMetadata,
	listProjectPlanDocuments,
	validateEditablePlanPath,
	validateEditableTemplatePath,
	type PlanFormatter,
} from "../../project-setup/service";
import { getColeoDir } from "../../config";
import { LocalWorkspaceAccess } from "../../workspace";
import { updateInfrastructureHealth } from "../../db/transactions";
import type { WorkspaceAccess, WorkspaceTextFile } from "../../workspace";
import { HttpError } from "../middleware";
import {
	isWorkbenchToolbarProjectionPath,
	listWorkbenchToolbarProjectionPaths,
	readWorkbenchToolbarProjectionFile,
} from "../workbench-toolbar-projection";
import { getServerWorkspaceAccess } from "../workspace-access";
import { broadcast } from "../websocket";

interface ProjectSetupContext {
	Variables: {
		db: Database;
	};
}

export interface ProjectSetupRouteOptions {
	workspace?: WorkspaceAccess;
	formatter?: PlanFormatter;
	publishCommand?: typeof ingestCommand;
	coleoDir?: string;
}

interface SetupTemplateFile extends WorkspaceTextFile {
	format: "yaml" | "toml" | "jinja";
}

async function listSetupTemplateFiles(coleoDir: string): Promise<SetupTemplateFile[]> {
	const locations = [
		{ directory: "templates", extension: /\.ya?ml$/i, format: "yaml" as const },
		{ directory: "arms", extension: /\.toml$/i, format: "toml" as const },
		{ directory: "src/brain/templates", extension: /\.jinja$/i, format: "jinja" as const },
	];
	const files: SetupTemplateFile[] = [];
	for (const location of locations) {
		let names: string[];
		try {
			names = await readdir(join(coleoDir, location.directory));
		} catch {
			continue;
		}
		for (const name of names.filter((entry) => location.extension.test(entry)).sort()) {
			const absolutePath = join(coleoDir, location.directory, name);
			const [content, metadata] = await Promise.all([readFile(absolutePath, "utf-8"), stat(absolutePath)]);
			files.push({
				path: `.coleo/${location.directory}/${name}`,
				content,
				contentHash: createHash("sha256").update(content).digest("hex"),
				size: metadata.size,
				modifiedAt: metadata.mtime.toISOString(),
				format: location.format,
			});
		}
	}
	return files;
}

async function writeSetupTemplateFile(
	coleoDir: string,
	path: string,
	content: string,
	expectedHash?: string | null,
): Promise<SetupTemplateFile> {
	const validated = validateEditableTemplatePath(path);
	const relativePath = validated.replace(/^\.coleo\//, "");
	const absolutePath = join(coleoDir, relativePath);
	let existing: string | null = null;
	try {
		existing = await readFile(absolutePath, "utf-8");
	} catch {
		// A missing file is valid when the caller is creating a new template.
	}
	const existingHash = existing === null ? null : createHash("sha256").update(existing).digest("hex");
	if (expectedHash !== undefined && expectedHash !== existingHash) {
		throw new HttpError(409, "This template changed since you opened it. Reload before saving your edits.");
	}
	await mkdir(dirname(absolutePath), { recursive: true });
	await writeFile(absolutePath, content, "utf-8");
	const metadata = await stat(absolutePath);
	return {
		path: validated,
		content,
		contentHash: createHash("sha256").update(content).digest("hex"),
		size: metadata.size,
		modifiedAt: metadata.mtime.toISOString(),
		format: validated.endsWith(".toml") ? "toml" : validated.endsWith(".jinja") ? "jinja" : "yaml",
	};
}

function taskCount(db: Database): number {
	return (db.query("SELECT COUNT(*) AS count FROM tasks").get() as { count: number } | null)?.count ?? 0;
}

const EDITABLE_DOCUMENT_PATH = /^(?:[^/]+\/)*[^/]+\.(?:md|markdown|txt|toml|jinja)$/i;

function validateEditableDocumentPath(path: string): string {
	const normalized = path.trim().replaceAll("\\", "/").replace(/^\.\//, "");
	if (!normalized || normalized.includes("\0") || normalized.split("/").includes("..")) {
		throw new Error("Choose a file inside the project workspace");
	}
	if (!EDITABLE_DOCUMENT_PATH.test(normalized)) {
		throw new Error("Only Markdown (.md), text (.txt), TOML (.toml), and Jinja (.jinja) files can be viewed and edited here");
	}
	return normalized;
}

function badRequestFrom(error: unknown, fallback: string): HttpError {
	if (error instanceof HttpError) return error;
	return HttpError.badRequest(error instanceof Error ? error.message : fallback);
}

async function recordBrainModelAccess(
	db: Database,
	issue: BrainModelAccessIssue | null,
): Promise<void> {
	const result = await updateInfrastructureHealth(db, [
		{
			component: "brain_model_api",
			healthy: issue === null,
			optional: false,
			error: issue ? serializeBrainModelAccessIssue(issue) : undefined,
		},
	]);
	if (!result.success) return;
	broadcast("brain", "brain.model_access_changed", {
		status: issue ? "blocked" : "available",
		issueCode: issue?.code,
	});
}

async function listProjectTreePaths(workspace: WorkspaceAccess): Promise<string[]> {
	const tracked = await workspace.gitFiles();
	if (tracked.length > 0) return tracked.sort();
	try {
		const scanned = await workspace.scan(["**/*"], { dot: true });
		return scanned.map((file) => file.path);
	} catch {
		return [];
	}
}

export function createProjectSetupRoutes(options: ProjectSetupRouteOptions = {}) {
	const app = new Hono<ProjectSetupContext>();
	const getWorkspace = (): WorkspaceAccess => options.workspace ?? getServerWorkspaceAccess();
	const formatter = options.formatter ?? formatPlanWithConfiguredModel;
	const coleoDir = options.coleoDir ?? getColeoDir();
	// .coleo is a virtual mount of the server's configured runtime directory.
	// It need not live inside the (possibly remote) project workspace.
	const runtimeWorkspace = new LocalWorkspaceAccess(coleoDir);
	const fileWorkspace = (path: string): { workspace: WorkspaceAccess; path: string } =>
		path.startsWith(".coleo/")
			? { workspace: runtimeWorkspace, path: path.slice(".coleo/".length) }
			: { workspace: getWorkspace(), path };
	const brainTemplates = new BrainTemplateManager(coleoDir, () => {});

	async function configPaths(): Promise<string[]> {
		await brainTemplates.ensureTemplatesExist();
		const [toolbarPaths, runtimeFiles] = await Promise.all([
			listWorkbenchToolbarProjectionPaths(coleoDir),
			fg(["**/*.{md,markdown,txt,toml,jinja}"], {
				cwd: runtimeWorkspace.root, dot: true, onlyFiles: true, followSymbolicLinks: false,
				ignore: ["**/.git/**", "**/node_modules/**"],
			}),
		]);
		return [...runtimeFiles.map((path) => `.coleo/${path}`), ...toolbarPaths].sort();
	}

	// The runtime directory is local even when the checkout lives on a remote Arm Host.
	app.get("/config", async (c) => c.json({ projectTree: await configPaths() }));
	app.get("/plan", async (c) => {
		const canonicalPlan = await getWorkspace().readText(CANONICAL_PLAN_PATH);
		return c.json({ canonicalPlan, defaultContent: DEFAULT_PLAN_TEMPLATE });
	});
	app.get("/required", async (c) => {
		if (taskCount(c.get("db")) > 0) return c.json({ required: false });
		const plan = await getWorkspace().readText(CANONICAL_PLAN_PATH);
		return c.json({ required: !plan || parsePlanContent(CANONICAL_PLAN_PATH, plan.content).tasks.length === 0 });
	});
	app.get("/documents", async (c) => {
		const workspace = getWorkspace();
		const [paths, projectDocuments] = await Promise.all([
			workspace.gitFiles(),
			listProjectDocumentMetadata(workspace),
		]);
		const projectTree = Array.from(new Set([
			...paths.filter((path) => path !== ".coleo" && !path.startsWith(".coleo/")),
			...projectDocuments.map((file) => file.path),
		])).sort();
		return c.json({ projectTree, projectDocuments });
	});

	// Compatibility for clients that still request the combined setup payload.
	app.get("/", async (c) => {
		const workspace = getWorkspace();
		const db = c.get("db");
		const runtimePaths = await configPaths();
		const [candidates, canonical, projectDocuments, templateFiles, workspaceTree] = await Promise.all([
			discoverProjectPlans(workspace),
			workspace.readText(CANONICAL_PLAN_PATH),
			listProjectPlanDocuments(workspace),
			listSetupTemplateFiles(coleoDir),
			listProjectTreePaths(workspace),
		]);
		const parsed = canonical ? parsePlanContent(CANONICAL_PLAN_PATH, canonical.content) : null;
		const tasks = taskCount(db);
		const canonicalTaskCount = parsed?.tasks.length ?? 0;
		const projectTree = Array.from(new Set([
			...workspaceTree.filter((path) => path !== ".coleo" && !path.startsWith(".coleo/")),
			...runtimePaths,
			...templateFiles.map((file) => file.path),
		])).sort();

		return c.json({
			required: tasks === 0 && canonicalTaskCount === 0,
			completed: tasks > 0 || canonicalTaskCount > 0,
			taskCount: tasks,
			canonicalPlan: canonical,
			canonicalTaskCount,
			candidates,
			projectDocuments,
			templateFiles,
			projectTree,
			recommendedPath: candidates[0]?.path ?? CANONICAL_PLAN_PATH,
			defaultContent: DEFAULT_PLAN_TEMPLATE,
			defaultTemplateContent: DEFAULT_ARM_TEMPLATE,
		});
	});

	app.get("/file", async (c) => {
		const rawPath = c.req.query("path");
		if (!rawPath) throw HttpError.badRequest("path is required");
		if (isWorkbenchToolbarProjectionPath(rawPath)) {
			const file = await readWorkbenchToolbarProjectionFile(coleoDir, rawPath);
			if (!file) throw HttpError.notFound("Toolbar configuration snapshot not found");
			return c.json({ file });
		}

		try {
			if (rawPath.startsWith(".coleo/src/brain/templates/")) {
        const path = validateEditableTemplatePath(rawPath);
        await brainTemplates.ensureTemplatesExist();
        const absolutePath = join(coleoDir, path.replace(/^\.coleo\//, ""));
        const [content, metadata] = await Promise.all([readFile(absolutePath, "utf8"), stat(absolutePath)]);
        return c.json({ file: { path, content, contentHash: createHash("sha256").update(content).digest("hex"),
          size: metadata.size, modifiedAt: metadata.mtime.toISOString() } });
      }
			const path = validateEditableDocumentPath(rawPath);
			const target = fileWorkspace(path);
			const file = await target.workspace.readText(target.path);
			if (!file) throw HttpError.notFound("File not found in the project workspace");
			return c.json({ file: { ...file, path } });
		} catch (error) {
			if (error instanceof HttpError) throw error;
			throw badRequestFrom(error, "Unable to read the file");
		}
	});

	app.put("/file", async (c) => {
		const body = await c.req.json<{
			path?: unknown;
			content?: unknown;
			expectedHash?: unknown;
			kind?: unknown;
		}>();
		if (typeof body.path !== "string" || typeof body.content !== "string") {
			throw HttpError.badRequest("path and content are required");
		}
		if (isWorkbenchToolbarProjectionPath(body.path)) {
			throw HttpError.badRequest("Toolbar configuration snapshots are read-only. Edit them in Toolbar Playground.");
		}
		if (body.expectedHash !== undefined && body.expectedHash !== null && typeof body.expectedHash !== "string") {
			throw HttpError.badRequest("expectedHash must be a string or null");
		}
		if (body.kind !== undefined && body.kind !== "plan" && body.kind !== "template" && body.kind !== "document") {
			throw HttpError.badRequest("kind must be plan, template, or document");
		}
		if (Buffer.byteLength(body.content, "utf-8") > 512 * 1024) {
			throw HttpError.badRequest("Setup files must be smaller than 512 KiB");
		}

		try {
			if (body.kind === "template" || body.path.startsWith(".coleo/src/brain/templates/")) {
        validateSwarmTemplate(body.path.split("/").at(-1)!, body.content);
				const file = await writeSetupTemplateFile(
					coleoDir,
					body.path,
					body.content,
					body.expectedHash as string | null | undefined,
				);
				return c.json({ file });
			}
			const path = body.kind === "document"
				? validateEditableDocumentPath(body.path)
				: validateEditablePlanPath(body.path);
			const target = fileWorkspace(path);
			const file = await target.workspace.writeText(target.path, body.content, {
				expectedHash: body.expectedHash as string | null | undefined,
			});
			if (path === CANONICAL_PLAN_PATH) {
				try {
					const { id } = await (options.publishCommand ?? ingestCommand)(c.get("db"), {
						from: "project-setup", to: "brain", type: "review_saved_plan", payload: { contentHash: file.contentHash },
					}, "api_publish");
					return c.json({ file: { ...file, path }, evaluationId: id });
				} catch (error) {
					const detail = error instanceof Error ? error.message : String(error);
					return c.json({ file: { ...file, path }, evaluationError: `Saved, but the Brain review could not be queued: ${detail}` });
				}
			}
			return c.json({ file: { ...file, path } });
		} catch (error) {
			throw badRequestFrom(error, "Unable to save the plan file");
		}
	});

	app.get("/internal/next-evaluation", async (c) => {
		const wait = Number(c.req.query("waitMs") ?? 0);
		if (!Number.isInteger(wait) || wait < 0 || wait > 20000) throw HttpError.badRequest("Invalid waitMs");
		return c.json({ request: await nextSavedPlanRequest(c.get("db"), wait, c.req.raw.signal) });
	});

	app.get("/evaluations/:id", (c) => {
		const row = c.get("db").query<{ status: string; error: string | null }, [string]>(
			"SELECT status, error FROM messages WHERE id = ? AND to_id = 'brain' AND message_type = 'review_saved_plan'",
		).get(c.req.param("id"));
		if (!row) throw new HttpError(404, "Saved plan review not found");
		return c.json(row);
	});

	// Draft only: saving and reviewing this revision uses the ordinary file PUT and its hash check.
	app.post("/draft", async (c) => {
		const { content, goal, mode } = await c.req.json<{ content?: unknown; goal?: unknown; mode?: unknown }>();
		if (mode !== undefined && mode !== "refine") throw HttpError.badRequest("Unknown draft mode");
		if (mode !== "refine" && (typeof goal !== "string" || !goal.trim() || goal.length > 4000)) {
			throw HttpError.badRequest("Describe the current goal in 1–4,000 characters.");
		}
		if (typeof content !== "string" || Buffer.byteLength(content, "utf-8") > 512 * 1024) {
			throw HttpError.badRequest("The current editor text is required and must be smaller than 512 KiB.");
		}
		try {
			const context = await collectPlanWorkspaceContext(getWorkspace());
			if (mode === "refine") {
				if (!content.trim()) throw HttpError.badRequest("Enter plan text or start from a new goal.");
				const formatted = await formatter(content, CANONICAL_PLAN_PATH, undefined, context, brainTemplates);
				if (formatted.modelIssue) await recordBrainModelAccess(c.get("db"), formatted.modelIssue);
				if (!hasStructuredPlanTasks(formatted.content)) throw HttpError.badRequest("The draft has no deliverable checklist.");
				return c.json({ draft: formatted.content, warning: formatted.formatterError });
			}
			const draft = await draftPlanForNewGoal(content, (goal as string).trim(), context, brainTemplates);
			return c.json({ draft });
		} catch (error) {
			throw badRequestFrom(error, "Could not draft the plan");
		}
	});

	app.post("/prepare", async (c) => {
		const workspace = getWorkspace();
		const body = await c.req.json<{
			sourcePath?: unknown;
			content?: unknown;
			expectedHash?: unknown;
		}>();
		if (typeof body.sourcePath !== "string" || typeof body.content !== "string") {
			throw HttpError.badRequest("sourcePath and content are required");
		}
		if (!body.content.trim()) throw HttpError.badRequest("Write or select a project plan before creating tasks");
		if (body.expectedHash !== undefined && body.expectedHash !== null && typeof body.expectedHash !== "string") {
			throw HttpError.badRequest("expectedHash must be a string or null");
		}
		if (Buffer.byteLength(body.content, "utf-8") > 512 * 1024) {
			throw HttpError.badRequest("Plan files must be smaller than 512 KiB");
		}

		const release = await acquirePlanEvaluation(coleoDir);
		if (!release) throw new HttpError(409, "Another plan evaluation is running. Wait for it to finish, then reopen the latest plan before preparing tasks.");
		try {
			const sourcePath = validateEditablePlanPath(body.sourcePath);
			const sourceExpectedHash = body.expectedHash as string | null | undefined;
			const source = await workspace.readText(sourcePath);
			if (sourceExpectedHash !== undefined && (source?.contentHash ?? null) !== sourceExpectedHash) {
				throw new HttpError(409, "The plan changed since you opened it. Your editor text has not been overwritten. Reopen the latest plan and reapply any unsaved edits before preparing tasks.");
			}
			// Capture the destination before the model runs, including imports from another file.
			const existingCanonical = sourcePath === CANONICAL_PLAN_PATH ? source : await workspace.readText(CANONICAL_PLAN_PATH);
			const canonicalExpectedHash = existingCanonical?.contentHash ?? null;
			if (sourcePath !== CANONICAL_PLAN_PATH) {
				await workspace.writeText(sourcePath, body.content, { expectedHash: sourceExpectedHash });
			}

			const workspaceContext = await collectPlanWorkspaceContext(workspace);
			const formatted = await formatter(
				body.content,
				sourcePath,
				undefined,
				workspaceContext,
				brainTemplates,
			);
			if (formatted.modelIssue) {
				await recordBrainModelAccess(c.get("db"), formatted.modelIssue);
			} else if (formatted.mode === "ai") {
				await recordBrainModelAccess(c.get("db"), null);
			}
			if (!hasStructuredPlanTasks(formatted.content)) {
				throw new Error("The prepared plan did not contain a phase with deliverable checklist items");
			}
			const canonicalPlan = await workspace.writeText(CANONICAL_PLAN_PATH, formatted.content, {
				expectedHash: canonicalExpectedHash,
			});
			const parsed = await parsePlanFile(CANONICAL_PLAN_PATH, workspace);
			if (parsed.errors.length > 0) throw new Error(parsed.errors.join("; "));
			if (parsed.tasks.length === 0) {
				throw new Error("The prepared plan did not contain any tasks. Add concrete goals or checklist items and try again.");
			}

			return c.json({
				completed: true,
				mode: formatted.mode,
				formatterError: formatted.formatterError,
				canonicalPlan,
				taskCount: parsed.tasks.length,
			});
		} catch (error) {
			const issue = getBrainModelAccessIssue(error);
			if (issue) await recordBrainModelAccess(c.get("db"), issue);
			throw badRequestFrom(error, "Unable to prepare the project plan");
		} finally {
			release();
		}
	});

	app.get("/task-changes", async c => c.json(await previewPlanTasks(c.get("db"), getWorkspace())));
	app.post("/task-changes", async c => {
		const body = await c.req.json<Record<string, unknown>>();
		if (typeof body.revision !== "string" || typeof body.replace !== "boolean" ||
			typeof body.addMissing !== "boolean" || !Array.isArray(body.retireIds) ||
			!body.retireIds.every((id: unknown) => typeof id === "string") ||
			(body.replace && (body.retireIds.length || body.addMissing))) {
			throw HttpError.badRequest("Review the task changes before confirming.");
		}
		const release = await acquirePlanEvaluation(coleoDir);
		if (!release) throw new HttpError(409, "A plan check is running. Refresh the review when it finishes.");
		try {
			const result = await applyPlanTasks(c.get("db"), getWorkspace(), {
				revision: body.revision, replace: body.replace, addMissing: body.addMissing,
				retireIds: [...new Set<string>(body.retireIds)],
			});
			broadcast("tasks", "tasks.regenerated", result);
			return c.json(result);
		} finally {
			release();
		}
	});
	app.post("/regenerate-tasks", () => {
		throw new HttpError(409, "Use Tasks → More → Replace unfinished tasks to preview and confirm a rebuild.");
	});

	return app;
}
