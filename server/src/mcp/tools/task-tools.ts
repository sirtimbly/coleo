/**
 * Task Tools
 * 
 * MCP tools for task management: claiming, completing, and reporting on tasks.
 */

import { z } from "zod";
import { SCREENSHOT_INSTRUCTIONS } from "../../shared/review-screenshot";
import { uploadReviewScreenshot } from "./review-screenshot";
import {
	API_BASE_URL,
	API_KEY,
	PROJECT_ROOT,
	ARM_ID,
	sendToBrain,
	logActivity,
	getPendingTasks,
	resolveTaskReferenceForTool,
	rememberRecentlyCompletedTask,
	clearRecentCompletedTaskExclusion,
} from "./utils";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const screenshotPath = z.string().optional().describe(SCREENSHOT_INSTRUCTIONS);
const uploadTarget = { projectRoot: PROJECT_ROOT, apiUrl: API_BASE_URL, apiKey: API_KEY };

/**
 * Register task-related tools on the MCP server
 */
export function registerTaskTools(server: McpServer): void {
	// Claim a task from the queue
	server.registerTool(
		"claim_task",
		{
			description:
				"Send an asynchronous claim request for a task. After calling, poll get_my_instructions to see the brain's assignment result.",
			inputSchema: {
				task_id: z.string().describe("The ID of the task to claim"),
			},
		},
		async ({ task_id }) => {
			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [
						{
							type: "text" as const,
							text: resolution.error,
						},
					],
				};
			}

			const resolvedTaskId = resolution.taskId;
			console.error(
				`[MCP] claim_task called by ${ARM_ID} for task ${resolvedTaskId}`,
			);
			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "task_assignment",
				payload: {
					action: "claim",
					taskId: resolvedTaskId,
				},
			});
			clearRecentCompletedTaskExclusion();

			logActivity(ARM_ID, "claim_task", resolvedTaskId, { messageId });
			console.error(`[MCP] claim_task completed, messageId: ${messageId}`);

			return {
				content: [
					{
						type: "text" as const,
						text: `${resolution.note ? `${resolution.note}\n\n` : ""}Task ${resolvedTaskId} claim request sent (message: ${messageId}). Brain will confirm assignment.`,
					},
				],
			};
		},
	);

	// Complete a task
	server.registerTool(
		"complete_task",
		{
			description:
				"Send an asynchronous completion report for a task with a summary. The brain processes it from the command queue.",
			inputSchema: {
				task_id: z.string().describe("The ID of the task"),
				summary: z.string().describe("Tell the operator what changed, where they can see the result, and how it was verified, using the evidence available."),
				screenshot_path: screenshotPath,
				artifacts: z
					.array(z.string())
					.optional()
					.describe("Related artifacts (commit hashes, file paths, etc.)"),
			},
		},
		async ({ task_id, summary, artifacts, screenshot_path }) => {
			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [
						{
							type: "text" as const,
							text: resolution.error,
						},
					],
				};
			}
			const resolvedTaskId = resolution.taskId;
			console.error(
				`[MCP] complete_task called by ${ARM_ID} for task ${resolvedTaskId}`,
			);
			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "task_complete",
				payload: {
					taskId: resolvedTaskId,
					summary,
					artifacts: artifacts || [],
					screenshotPath: screenshot_path ? await uploadReviewScreenshot(screenshot_path, uploadTarget) : undefined,
				},
			});
			// Guard against queue-processing races: the immediate next briefing should
			// not return the same task (or its verify follow-up) to this same arm.
			rememberRecentlyCompletedTask(resolvedTaskId);

			logActivity(ARM_ID, "complete_task", resolvedTaskId, {
				messageId,
				summary,
				artifacts: artifacts || [],
				artifactCount: (artifacts || []).length,
			});

			return {
				content: [
					{
						type: "text" as const,
						text: `${resolution.note ? `${resolution.note}\n\n` : ""}Task ${resolvedTaskId} marked complete. Summary sent to brain (message: ${messageId}).`,
					},
				],
			};
		},
	);

	// Submit a status report for a task
	server.registerTool(
		"submit_status_report",
		{
			description:
				"Submit a status report for a task in progress or just completed. Use this to report issues, blockers, or completion with issues that require brain re-evaluation.",
			inputSchema: {
				task_id: z.string().describe("The ID of the task this report is for"),
				status: z
					.enum([
						"on_track",
						"blocked",
						"issues_found",
						"needs_review",
						"completed_with_issues",
					])
					.describe(
						"Current status: on_track (normal progress), blocked (cannot continue), issues_found (found problems), needs_review (needs human/other arm review), completed_with_issues (done but with problems)",
					),
				summary: z
					.string()
					.describe("Explain what has been achieved or is blocked and what that means for the task, without assuming the operator has read prior reports."),
				issues: z
					.array(z.string())
					.optional()
					.describe("List of issues discovered during work"),
				blockers: z
					.array(z.string())
					.optional()
					.describe("List of blockers preventing progress"),
				next_steps: z
					.string()
					.optional()
					.describe("Suggested next steps if issues were found"),
				files_changed: z
					.array(z.string())
					.optional()
					.describe("List of files modified"),
				tests_status: z
					.enum(["passing", "failing", "not_run"])
					.optional()
					.describe("Status of tests if run"),
				screenshot_path: z
					.string()
					.optional()
					.describe("(optional) Path to screenshot showing the work"),
			},
		},
		async ({
			task_id,
			status,
			summary,
			issues,
			blockers,
			next_steps,
			files_changed,
			tests_status,
			screenshot_path,
		}) => {
			if (status === "blocked" && !blockers?.some((blocker) => blocker.trim())) {
				return {
					content: [
						{
							type: "text" as const,
							text: "A blocked status report requires at least one concrete blocker.",
						},
					],
					isError: true,
				};
			}
			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [
						{
							type: "text" as const,
							text: resolution.error,
						},
					],
				};
			}
			const resolvedTaskId = resolution.taskId;
			const reportId = `sr-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "status_report",
				payload: {
					id: reportId,
					taskId: resolvedTaskId,
					armId: ARM_ID,
					status,
					summary,
					issues: issues || [],
					blockers: blockers || [],
					nextSteps: next_steps,
					filesChanged: files_changed || [],
					testsStatus: tests_status,
					screenshotPath: screenshot_path,
				},
			});

			logActivity(ARM_ID, "submit_status_report", resolvedTaskId, {
				messageId,
				reportId,
				status,
				summary,
				issues: issues || [],
				blockers: blockers || [],
				nextSteps: next_steps,
				filesChanged: files_changed || [],
				testsStatus: tests_status,
				screenshotPath: screenshot_path,
			});

			return {
				content: [
					{
						type: "text" as const,
						text: `${resolution.note ? `${resolution.note}\n\n` : ""}Status report ${reportId} submitted for task ${resolvedTaskId} (message: ${messageId}).`,
					},
				],
			};
		},
	);

	server.registerTool(
		"review_blocked_task",
		{
			description:
				"Report the result of a brain-requested blocked-task review. Decide whether the task can resume, is still blocked for a concrete reason, or is no longer relevant.",
			inputSchema: {
				task_id: z.string().describe("ID of the blocked task being reviewed"),
				outcome: z
					.enum(["unblocked", "still_blocked", "irrelevant"])
					.describe("unblocked resumes the task; irrelevant cancels it; still_blocked schedules another review"),
				summary: z.string().min(1).describe("Evidence and conclusion from the review"),
				reason: z
					.string()
					.optional()
					.describe("Explain what cannot proceed and why; if a human must act, name the decision or input needed. Required for still_blocked."),
				category: z
					.enum(["dependency", "bug", "file_claim", "environment", "human", "arm", "unknown"])
					.optional()
					.describe("Category for an updated blocker"),
				needs_human: z
					.boolean()
					.optional()
					.describe("Whether progress now requires a human response or decision"),
			},
		},
		async ({ task_id, outcome, summary, reason, category, needs_human }) => {
			if (outcome === "still_blocked" && !reason?.trim()) {
				return {
					content: [
						{
							type: "text" as const,
							text: "still_blocked requires a concrete reason.",
						},
					],
					isError: true,
				};
			}

			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [{ type: "text" as const, text: resolution.error }],
					isError: true,
				};
			}

			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "blocked_task_review",
				payload: {
					taskId: resolution.taskId,
					outcome,
					summary: summary.trim(),
					reason: reason?.trim(),
					category,
					needsHuman: needs_human === true,
				},
			});

			logActivity(ARM_ID, "review_blocked_task", resolution.taskId, {
				messageId,
				outcome,
				needsHuman: needs_human === true,
			});

			return {
				content: [
					{
						type: "text" as const,
						text: `Blocked-task review submitted for ${resolution.taskId}: ${outcome}.`,
					},
				],
			};
		},
	);

	// Acknowledge a task
	server.registerTool(
		"acknowledge_task",
		{
			description: "Acknowledge that you've received and started working on a task",
			inputSchema: {
				task_id: z.string().describe("The ID of the task"),
				screenshot_path: z
					.string()
					.optional()
					.describe("(optional) Path to screenshot showing the work"),
			},
		},
		async ({ task_id, screenshot_path }) => {
			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [
						{
							type: "text" as const,
							text: resolution.error,
						},
					],
				};
			}
			const resolvedTaskId = resolution.taskId;
			console.error(
				`[MCP] acknowledge_task called by ${ARM_ID} for task ${resolvedTaskId}`,
			);
			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "task_acknowledge",
				payload: {
					taskId: resolvedTaskId,
					screenshotPath: screenshot_path,
				},
			});

			logActivity(ARM_ID, "acknowledge_task", resolvedTaskId, { messageId });

			return {
				content: [
					{
						type: "text" as const,
						text: `${resolution.note ? `${resolution.note}\n\n` : ""}Task ${resolvedTaskId} acknowledged (message: ${messageId}).`,
					},
				],
			};
		},
	);

	// Validate a task completion
	server.registerTool(
		"validate_task",
		{
			description:
				"Validate a task completion as the assigned validator. Report whether the work is complete and correct.",
			inputSchema: {
				task_id: z.string().describe("The ID of the task being validated"),
				approved: z
					.boolean()
					.describe("Whether the task completion is approved (true) or rejected (false)"),
				notes: z
					.string()
					.describe(
						"Start with what you observed in plain language for the human reviewer. " +
						"For bug investigations, say whether you reproduced the original bug, what you did, " +
						"and what happened instead of the expected behavior. Distinguish testing a fix from " +
						"reproducing the original. State any uncertainty up front. Put technical references last.",
					),
				screenshot_path: screenshotPath,
			},
		},
		async ({ task_id, approved, notes, screenshot_path }) => {
			const resolution = resolveTaskReferenceForTool(task_id);
			if ("error" in resolution) {
				return {
					content: [
						{
							type: "text" as const,
							text: resolution.error,
						},
					],
				};
			}
			const resolvedTaskId = resolution.taskId;
			console.error(
				`[MCP] validate_task called by ${ARM_ID} for task ${resolvedTaskId}`,
			);
			const messageId = await sendToBrain({
				from: ARM_ID,
				to: "brain",
				type: "task_validation",
				payload: {
					taskId: resolvedTaskId,
					approved,
					notes,
					screenshotPath: screenshot_path ? await uploadReviewScreenshot(screenshot_path, uploadTarget) : undefined,
				},
			});

			logActivity(ARM_ID, "validate_task", resolvedTaskId, { messageId, approved });

			return {
				content: [
					{
						type: "text" as const,
						text: `${resolution.note ? `${resolution.note}\n\n` : ""}Task ${resolvedTaskId} validation submitted: ${approved ? "APPROVED" : "REJECTED"} (message: ${messageId}).`,
					},
				],
			};
		},
	);

	// Get my instructions
	server.registerTool(
		"get_my_instructions",
		{
			description:
				"Get tasks and instructions assigned to this arm by the brain. Call this when you first start to see what you should work on.",
			inputSchema: {},
		},
		async () => {
			console.error(`[MCP] get_my_instructions called by ${ARM_ID}`);

			// Import here to avoid circular dependencies
			const tasks = await getPendingTasks();

			// Find tasks assigned to this arm
			const myTasks = tasks.filter(
				(t) => t.assignedTo === ARM_ID || t.status === "pending",
			);

			if (myTasks.length === 0) {
				return {
					content: [
						{
							type: "text" as const,
							text: "No tasks currently assigned to you. Use get_full_briefing to check for available work.",
						},
					],
				};
			}

			const taskList = myTasks
				.map(
					(t) =>
						`- ${t.status === "claimed" ? "[CLAIMED] " : ""}${t.subject} (${t.id})`,
				)
				.join("\n");

			return {
				content: [
					{
						type: "text" as const,
						text: `You have ${myTasks.length} task(s):\n\n${taskList}`,
					},
				],
			};
		},
	);
}
