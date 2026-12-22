import type { WorkspaceAccess, WorkspaceTextFile } from "../workspace";
import { getColeoDir, loadConfig } from "../config";
import { canUseBrainModel, resolveBrainModelConfig } from "../brain/model-config";
import { CodexCliError } from "../brain/codex-cli";
import { requestBrainCompletion } from "../brain/model-completion";
import {
	BrainModelAccessError,
	detectBrainModelAccessIssue,
	type BrainModelAccessIssue,
} from "../brain/model-access";
import { findUnplannedPhases, insertPhaseDeliverables, phaseDeliverablesSchema } from "./phase-deliverables";
import { BrainTemplateManager } from "../brain/template-manager";

export const CANONICAL_PLAN_PATH = ".project/plan.md";
export { DEFAULT_ARM_TEMPLATE } from "../config/default-arm-templates";
export const DEFAULT_PLAN_TEMPLATE = `# Project Plan

Describe what you want to build, who it is for, and the important constraints. You can write prose or a checklist; Coleo will organize the plan and add task checkboxes without losing your commentary.

## Goals

-

## Requirements

-
`;

const PLAN_PATTERNS = [
	".project/**/*.md",
	".coleo/**/*.{md,markdown,txt}",
	".plans/**/*.{md,markdown,txt}",
	"plans/**/*.{md,markdown,txt}",
	"planning/**/*.{md,markdown,txt}",
	"docs/**/*.{md,markdown,txt}",
	"documentation/**/*.{md,markdown,txt}",
	"*{plan,Plan,PLAN,roadmap,Roadmap,ROADMAP,requirements,Requirements,REQUIREMENTS,spec,Spec,SPEC}*.{md,markdown,txt}",
];

const EDITABLE_PLAN_PATH = /^(?:\.project|\.coleo|\.plans|plans|planning|docs|documentation)\/(?:[^/]+\/)*[^/]+\.(?:md|markdown|txt)$/i;
const ROOT_PLAN_PATH = /^[^/]*(?:plan|roadmap|requirements|spec)[^/]*\.(?:md|markdown|txt)$/i;
const MAX_CANDIDATE_BYTES = 512 * 1024;
const RECENT_CHANGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ProjectPlanCandidate {
	path: string;
	content: string;
	contentHash: string;
	size: number;
	modifiedAt: string;
	score: number;
	reasons: string[];
}

export interface ProjectPlanDocument extends WorkspaceTextFile {
	recentlyChanged: boolean;
}

export interface PlanFormatterResult {
	content: string;
	mode: "ai" | "structured";
	formatterError?: string;
	modelIssue?: BrainModelAccessIssue;
}

export interface PlanWorkspaceContext {
	gitStatus: string;
	files: string[];
	planDocuments?: Array<{ path: string; content: string }>;
}

export type PlanFormatter = (
	content: string,
	sourcePath: string,
	guidance?: string,
	workspaceContext?: PlanWorkspaceContext,
	templates?: BrainTemplateManager,
) => Promise<PlanFormatterResult>;

export interface PlanEvaluationPrompt {
	system: string;
	user: string;
}

const MAX_PLANNING_FILES = 1_000;
const MAX_PLANNING_FILE_DEPTH = 6;
const IGNORED_PLANNING_DIRECTORIES = new Set([
	".git",
	"node_modules",
	"dist",
	"build",
	"coverage",
	"vendor",
]);

function pathFromGitStatusLine(line: string): string | null {
	if (line.startsWith("... [")) return null;
	const value = line.slice(3).trim().split(" -> ").at(-1)?.replace(/^"|"$/g, "");
	return value || null;
}

/** Builds planning context from file names and Git metadata without reading project file contents. */
export async function collectPlanWorkspaceContext(
	workspace: WorkspaceAccess,
): Promise<PlanWorkspaceContext> {
	const [gitStatus, trackedFiles] = await Promise.all([
		workspace.gitStatus(),
		workspace.gitFiles(),
	]);
	const statusFiles = gitStatus
		.split(/\r?\n/)
		.filter(Boolean)
		.flatMap((line) => pathFromGitStatusLine(line) ?? []);
	const files = Array.from(new Set([...trackedFiles, ...statusFiles]))
		.map((path) => path.replaceAll("\\", "/").replace(/^\.\//, ""))
		.filter((path) => {
			const segments = path.split("/");
			return segments.length <= MAX_PLANNING_FILE_DEPTH
				&& !segments.some((segment) => IGNORED_PLANNING_DIRECTORIES.has(segment));
		})
		.sort()
		.slice(0, MAX_PLANNING_FILES);

	return {
		gitStatus: gitStatus.trim().slice(0, 100_000),
		files,
	};
}

export function hasStructuredPlanTasks(content: string): boolean {
	return /^##\s+Phase\s+\d/im.test(content)
		&& /^###\s+(?:Deliverables|Tasks)\s*$/im.test(content)
		&& /^-\s+\[[ xX]\]\s+\S+/m.test(content);
}

export function preservesPlanContext(source: string, formatted: string): boolean {
	const words = (value: string): string[] => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const sourceWords = words(source);
	if (sourceWords.length === 0) return true;
	const formattedWords = words(formatted);
	if (formattedWords.length < sourceWords.length * 0.75) return false;

	const sourceVocabulary = new Set(sourceWords);
	const formattedVocabulary = new Set(formattedWords);
	let preservedWords = 0;
	for (const word of sourceVocabulary) {
		if (formattedVocabulary.has(word)) preservedWords += 1;
	}
	return preservedWords / sourceVocabulary.size >= 0.9;
}

export function validateEditablePlanPath(path: string): string {
	const normalized = path.trim().replaceAll("\\", "/").replace(/^\.\//, "");
	if (!normalized || normalized.includes("\0") || normalized.split("/").includes("..")) {
		throw new Error("Choose a plan file inside the project workspace");
	}
	if (!EDITABLE_PLAN_PATH.test(normalized) && !ROOT_PLAN_PATH.test(normalized)) {
		throw new Error("Plan files must be Markdown or text in .project, .coleo, .plans, plans, planning, docs, or documentation");
	}
	return normalized;
}

export function validateEditableTemplatePath(path: string): string {
	const normalized = path.trim().replaceAll("\\", "/").replace(/^\.\//, "");
	if (!normalized || normalized.includes("\0") || normalized.split("/").includes("..")) {
		throw new Error("Choose a template file inside the Coleo configuration directory");
	}
	if (!/^\.coleo\/templates\/[^/]+\.ya?ml$/i.test(normalized)
		&& !/^\.coleo\/arms\/[^/]+\.toml$/i.test(normalized)
		&& !/^\.coleo\/src\/brain\/templates\/[^/]+\.jinja$/i.test(normalized)) {
		throw new Error("Templates must be Arm YAML in .coleo/templates, legacy TOML in .coleo/arms, or Brain Jinja prompts in .coleo/src/brain/templates");
	}
	return normalized;
}

function candidateScore(file: WorkspaceTextFile): { score: number; reasons: string[] } {
	const path = file.path.toLowerCase();
	const name = path.split("/").at(-1) || path;
	const sample = file.content.slice(0, 100_000);
	const reasons: string[] = [];
	let score = 0;

	if (file.path === CANONICAL_PLAN_PATH) {
		score += 100;
		reasons.push("Coleo project plan");
	}
	if (/plan|roadmap|requirements|spec|brief|proposal/.test(name)) {
		score += 35;
		reasons.push("plan-like filename");
	}
	if (/^(?:\.project|\.coleo|\.plans|plans|planning)\//.test(path)) {
		score += 20;
		reasons.push("planning directory");
	} else if (/^(?:docs|documentation)\//.test(path)) {
		score += 8;
		reasons.push("documentation directory");
	}
	if (/^#{1,3}\s+(?:project\s+)?(?:plan|roadmap|requirements|goals|milestones|implementation)/im.test(sample)) {
		score += 25;
		reasons.push("planning headings");
	}
	if (/^-\s+\[[ xX]\]\s+/m.test(sample)) {
		score += 20;
		reasons.push("task checklist");
	}
	if (/\b(?:milestone|deliverable|scope|objective|phase\s+\d|acceptance criteria)\b/i.test(sample)) {
		score += 12;
		reasons.push("planning language");
	}

	return { score, reasons };
}

export async function discoverProjectPlans(workspace: WorkspaceAccess): Promise<ProjectPlanCandidate[]> {
	const metadataByPath = new Map<string, Awaited<ReturnType<WorkspaceAccess["scan"]>>[number]>();
	const scanResults = await Promise.all(PLAN_PATTERNS.map(async (pattern) => {
		try {
			return await workspace.scan([pattern], {
				ignore: ["**/.git/**", "**/node_modules/**", "**/dist/**", "**/build/**", "**/vendor/**"],
				maxFiles: 500,
			});
		} catch {
			// One very broad directory should not hide candidates from the other
			// conventional locations. Oversized scans are skipped independently.
			return [];
		}
	}));
	for (const matches of scanResults) {
		for (const match of matches) metadataByPath.set(match.path, match);
	}
	const candidates: ProjectPlanCandidate[] = [];

	for (const entry of metadataByPath.values()) {
		if (entry.size > MAX_CANDIDATE_BYTES) continue;
		const file = await workspace.readText(entry.path);
		if (!file || !file.content.trim()) continue;
		const scored = candidateScore(file);
		if (scored.score < 20) continue;
		candidates.push({
			path: file.path,
			content: file.content,
			contentHash: file.contentHash,
			size: file.size,
			modifiedAt: file.modifiedAt,
			score: scored.score,
			reasons: scored.reasons,
		});
	}

	return candidates
		.sort((left, right) => right.score - left.score || left.path.localeCompare(right.path))
		.slice(0, 20);
}

/** Lists the bounded, human-facing project documentation workspace for the plan viewer. */
export async function listProjectDocumentMetadata(
	workspace: WorkspaceAccess,
): Promise<Omit<ProjectPlanDocument, "content">[]> {
	const metadata = await workspace.scan([
		".project/*.{md,markdown,txt}",
		".project/**/*.{md,markdown,txt}",
	], { maxFiles: 300 });
	const recentAfter = Date.now() - RECENT_CHANGE_MS;
	return metadata.map((file) => ({ ...file, recentlyChanged: Date.parse(file.modifiedAt) >= recentAfter }));
}

export async function listProjectPlanDocuments(workspace: WorkspaceAccess): Promise<ProjectPlanDocument[]> {
	const metadata = await listProjectDocumentMetadata(workspace);
	const documents: ProjectPlanDocument[] = [];
	for (const entry of metadata) {
		if (entry.size > MAX_CANDIDATE_BYTES) continue;
		const file = await workspace.readText(entry.path);
		if (!file) continue;
		documents.push({
			...file,
			recentlyChanged: entry.recentlyChanged,
		});
	}
	return documents.sort((left, right) => left.path.localeCompare(right.path));
}

function cleanTaskText(value: string): string {
	return value
		.replace(/^[-*+]\s+/, "")
		.replace(/^\d+[.)]\s+/, "")
		.replace(/^\[[ xX]\]\s+/, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 180);
}

export function formatPlanWithoutModel(content: string, _sourcePath: string): string {
	if (hasStructuredPlanTasks(content)) {
		return content.trimEnd() + "\n";
	}

	const lines = content.split(/\r?\n/);
	const tasks: string[] = [];
	const sectionHeadings: string[] = [];
	for (const line of lines) {
		const heading = line.match(/^#{2,4}\s+(.+)/)?.[1]?.trim();
		if (heading && !/^(?:goals?|overview|background|context)$/i.test(heading)) {
			sectionHeadings.push(heading);
		}
		if (/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/.test(line)) {
			const task = cleanTaskText(line.trim());
			if (task && !tasks.includes(task)) tasks.push(task);
		}
	}

	if (tasks.length === 0) {
		for (const heading of sectionHeadings) {
			const task = cleanTaskText(heading);
			if (task && !tasks.includes(task)) tasks.push(task);
		}
	}

	if (tasks.length === 0) {
		const paragraphs = content
			.split(/\n\s*\n/)
			.map((paragraph) => cleanTaskText(paragraph.replace(/^#+\s*/, "")))
			.filter((paragraph) => paragraph.length >= 12);
		tasks.push(...paragraphs.slice(0, 12));
	}

	if (tasks.length === 0) {
		throw new Error("Add at least one goal, requirement, heading, or checklist item before creating tasks");
	}

	return `${content.trimEnd()}

## Phase 1: Initial Project Work

### Deliverables

${tasks.slice(0, 50).map((task) => `- [ ] ${task}`).join("\n")}
`;
}

function stripMarkdownFence(value: string): string {
	return value.trim().replace(/^```(?:markdown|md)?\s*/i, "").replace(/\s*```$/, "").trim();
}

export async function renderPlanEvaluationPrompt(
	templates: BrainTemplateManager,
	content: string,
	sourcePath: string,
	guidance?: string,
	workspaceContext?: PlanWorkspaceContext,
	systemTemplate = "plan-evaluation-system-prompt.jinja",
): Promise<PlanEvaluationPrompt> {
	await templates.ensureTemplatesExist();
	const referencedPlanDocuments = workspaceContext?.planDocuments
		?.map((document) => `--- ${document.path} ---\n${document.content}`)
		.join("\n\n") || "(none)";
	const [system, user] = await Promise.all([
		templates.renderTemplate(systemTemplate),
		templates.renderTemplate("plan-evaluation-user-prompt.jinja", {
			source_path: sourcePath,
			guidance: guidance?.trim() || "No additional guidance.",
			git_status: workspaceContext?.gitStatus || "(empty)",
			max_file_depth: MAX_PLANNING_FILE_DEPTH,
			project_files: workspaceContext?.files.join("\n") || "(none found)",
			referenced_plan_documents: referencedPlanDocuments,
			project_plan: content,
		}),
	]);
	return { system, user };
}

async function evaluateConfiguredPlan(
	content: string,
	sourcePath: string,
	guidance?: string,
	workspaceContext?: PlanWorkspaceContext,
	templates?: BrainTemplateManager,
	operation: "enhance" | "readiness" | "new-goal" = "enhance",
): Promise<PlanFormatterResult> {
	const validationOnly = operation === "readiness";
	const newGoal = operation === "new-goal";
	const config = resolveBrainModelConfig((await loadConfig(templates?.coleoDir)).brain);
	if (!canUseBrainModel(config)) {
		if (newGoal) throw new Error("Configure a Brain model before drafting a plan for a new goal.");
		if (validationOnly) throw new Error("Configure a Brain model API key before evaluating the saved plan");
		if (guidance?.trim()) {
			throw new Error("Configure a Brain model API key before regenerating tasks");
		}
		return {
			content: formatPlanWithoutModel(content, sourcePath),
			mode: "structured",
			formatterError: "Configure a Brain model API key before using AI plan formatting",
		};
	}

	const model = config.model || "Codex CLI default";
	const completionTokenBudget = validationOnly ? 4_000 : Math.min(
		64_000,
		Math.max(8_000, Math.ceil(content.length / 3) + 4_000),
	);
	// Full-plan rewrites can produce tens of thousands of tokens. Allow for
	// generation plus provider startup, while retaining a finite request deadline.
	const timeoutMs = validationOnly ? 300_000 : Math.min(900_000, 120_000 + Math.ceil(completionTokenBudget / 50) * 1_000);
	let requestSignal: AbortSignal | undefined;
	try {
		const prompt = await renderPlanEvaluationPrompt(
			templates || new BrainTemplateManager(getColeoDir(), () => {}),
			content,
			sourcePath,
			newGoal ? undefined : guidance,
			workspaceContext,
			newGoal ? "plan-new-goal-system-prompt.jinja" : undefined,
		);
		if (newGoal) prompt.user += `\n\nOperator's current goal and scope changes:\n${guidance}`;
		const unplanned = operation === "enhance" && !guidance?.trim() ? findUnplannedPhases(content) : [];
		if (unplanned.length) {
			prompt.system += "\nFor this partially completed plan Coleo preserves the Markdown and inserts your proposed tasks. "
				+ "Return JSON with a phases array in the supplied order. Each entry must contain the exact heading "
				+ "and a tasks array of concrete, dependency-ordered, single-line task titles. "
				+ "Use the complete plan for scope and prerequisites. Treat checked items as completed. "
				+ "Return at least one deliverable for each requested phase.";
			prompt.user += "\n\nPhase headings to fill, in order:\n" + JSON.stringify(unplanned.map(phase => phase.heading));
		}
		if (validationOnly) {
			prompt.system = await (templates || new BrainTemplateManager(getColeoDir(), () => {}))
				.renderTemplate("plan-readiness-system-prompt.jinja");
		}
		requestSignal = AbortSignal.timeout(timeoutMs);
		const response = await requestBrainCompletion(config, {
			system: prompt.system,
			user: prompt.user,
			maxCompletionTokens: completionTokenBudget,
			json: validationOnly,
			schema: unplanned.length ? phaseDeliverablesSchema : undefined,
		}, { signal: requestSignal });
		if (!response.ok) {
			const rawBody = (await response.text()).trim();
			const modelIssue = detectBrainModelAccessIssue(
				response.status,
				rawBody,
				config.provider,
			);
			if (modelIssue) throw new BrainModelAccessError(modelIssue);
			let detail = rawBody;
			if (rawBody) {
				try {
					const payload = JSON.parse(rawBody) as unknown;
					if (typeof payload === "object" && payload !== null) {
						const body = payload as Record<string, unknown>;
						const nestedError = typeof body.error === "object" && body.error !== null
							? body.error as Record<string, unknown>
							: null;
						detail = typeof nestedError?.message === "string"
							? nestedError.message
							: typeof body.message === "string"
								? body.message
								: typeof body.error === "string" ? body.error : rawBody;
					}
				} catch {
					// Plain-text provider responses are useful diagnostics too.
				}
			}
			const normalizedDetail = detail.replace(/\s+/g, " ").slice(0, 1_000);
			const statusText = response.statusText.trim();
			throw new Error(
				`Plan formatter returned ${response.status}${statusText ? ` ${statusText}` : ""}${normalizedDetail ? `: ${normalizedDetail}` : ""}`,
			);
		}
		const body = await response.json() as {
			choices?: Array<{
				finish_reason?: string | null;
				message?: { content?: string | null };
			}>;
		};
		const formatted = stripMarkdownFence(body.choices?.[0]?.message?.content || "");
		if (!formatted) {
			const finishReason = body.choices?.[0]?.finish_reason;
			throw new Error(
				finishReason
					? `Plan formatter returned no text (finish reason: ${finishReason})`
					: "Plan formatter returned no text",
			);
		}
		if (validationOnly) {
			let verdict: unknown;
			try { verdict = JSON.parse(formatted); } catch { throw new Error("Plan evaluator returned invalid JSON"); }
			if (!verdict || typeof verdict !== "object" || !("ready" in verdict) || !("blockers" in verdict)
				|| typeof verdict.ready !== "boolean" || !Array.isArray(verdict.blockers)
				|| !verdict.blockers.every((item: unknown) => typeof item === "string" && item.trim().length > 0)) {
				throw new Error("Plan evaluator returned an invalid readiness verdict");
			}
			if (verdict.ready !== (verdict.blockers.length === 0)) throw new Error("Plan evaluator returned an inconsistent readiness verdict");
			if (!verdict.ready) throw new Error(`Plan validation failed: ${verdict.blockers.join("; ").slice(0, 2_000)}`);
			return { content, mode: "ai" };
		}
		if (unplanned.length) {
			return { content: insertPhaseDeliverables(content, unplanned, formatted), mode: "ai" };
		}
		if (!hasStructuredPlanTasks(formatted)) {
			throw new Error("Plan formatter returned an unsupported plan structure");
		}
		if (!newGoal && !preservesPlanContext(content, formatted)) {
			throw new Error("Plan formatter omitted source context. The proposed rewrite was discarded because it did not retain enough of the original wording.");
		}
		return { content: formatted.trimEnd() + "\n", mode: "ai" };
	} catch (error) {
		const timedOut = requestSignal?.aborted
			|| (error instanceof Error && error.name === "TimeoutError");
		const failure = timedOut
			? new Error(`Plan formatter timed out while evaluating with ${model} (request deadline: ${Math.round(timeoutMs / 1_000)} seconds). The source plan was preserved. Retry or select a faster Brain model.`, { cause: error })
			: error instanceof CodexCliError ? new Error(`Plan formatter could not use Codex CLI: ${error.message}`, { cause: error }) : error;
		if (operation !== "enhance" || guidance?.trim()) throw failure;
		return {
			content: formatPlanWithoutModel(content, sourcePath),
			mode: "structured",
			formatterError: failure instanceof Error ? failure.message : String(failure),
			...(error instanceof BrainModelAccessError
				? { modelIssue: error.issue }
				: {}),
		};
	}
}

/** Explicit preparation may rewrite plan files. */
export const formatPlanWithConfiguredModel: PlanFormatter = (content, sourcePath, guidance, context, templates) =>
	evaluateConfiguredPlan(content, sourcePath, guidance, context, templates);

/** The dispatch gate reviews the saved plan without generating replacement text. */
export const validatePlanForExecution: PlanFormatter = (content, sourcePath, _guidance, context, templates) =>
	evaluateConfiguredPlan(content, sourcePath, "Assess whether the next unfinished work can safely begin. Do not rewrite the plan.", context, templates, "readiness");

export async function draftPlanForNewGoal(
	previousPlan: string, goal: string, context: PlanWorkspaceContext, templates: BrainTemplateManager,
): Promise<string> {
	const draft = await evaluateConfiguredPlan(previousPlan, CANONICAL_PLAN_PATH, goal, context, templates, "new-goal");
	return draft.content;
}
