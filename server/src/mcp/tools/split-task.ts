import { splitTaskSchema } from "../../types/task-split";
import { API_BASE_URL, API_KEY, ARM_ID } from "../utils";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SplitTaskResult } from "../../types/task-split";

export function registerSplitTaskTool(server: McpServer): void {
	server.registerTool("split_task", {
		description: "Split your active task into prepared drafts in one operation. Each child records the original task as its source. Any blocks_parent child releases the original to wait for its prerequisites. Reuse the same request_id and inputs to retry safely.",
		inputSchema: splitTaskSchema.shape,
	}, async ({ task_id, ...input }) => {
		try {
			const response = await fetch(`${API_BASE_URL}/api/tasks/${encodeURIComponent(task_id)}/split`, {
				method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": API_KEY },
				body: JSON.stringify({ ...input, preparedBy: ARM_ID }), signal: AbortSignal.timeout(10_000),
			});
			if (!response.ok) {
				const failure = await response.json().catch(() => null) as { error?: string } | null;
				throw new Error(failure?.error || `Task split failed (HTTP ${response.status})`);
			}
			const result = await response.json() as SplitTaskResult;
			return { content: [{ type: "text", text: JSON.stringify(result) }] };
		} catch (error) {
			return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Task split failed" }] };
		}
	});
}
