import { z } from "zod";
import { API_BASE_URL, API_KEY } from "../utils";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

// Keep results useful to arms without returning potentially large context bundles or attachments.
const taskPage = z.object({
  tasks: z.array(z.object({
    id: z.string(),
    subject: z.string(),
    description: z.string(),
    status: z.string(),
    priority: z.string(),
    assignedTo: z.string().nullable(),
    phase: z.string().nullable(),
    sourceRef: z.string().nullable(),
  })),
  pagination: z.object({ offset: z.number().int(), limit: z.number().int(), total: z.number().int() }),
});

export function registerListTasksTool(server: McpServer): void {
  server.registerTool("list_tasks", {
    description: "List the Brain's live tasks across all arms and statuses, newest first. " +
      "Optionally search by text or filter by status. For the next page, repeat the same filters " +
      "with offset=nextOffset until nextOffset is null.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().trim().optional().describe("Case-insensitive substring of subject, description, or phase"),
      status: z.enum(["draft", "pending", "claimed", "in_progress", "completing", "completed", "failed", "blocked", "cancelled"])
        .optional().describe("Omit to include all statuses"),
      limit: z.number().int().min(1).max(500).default(25),
      offset: z.number().int().nonnegative().default(0),
    },
  }, async ({ query, status, limit, offset }) => {
    const params = new URLSearchParams({ sort: "created-desc", limit: String(limit), offset: String(offset) });
    if (query) params.set("search", query);
    if (status) params.set("status", status);
    try {
      const response = await fetch(`${API_BASE_URL}/api/tasks?${params}`, {
        headers: { "X-API-Key": API_KEY },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Brain task API returned HTTP ${response.status}`);
      const { tasks, pagination } = taskPage.parse(await response.json());
      const end = pagination.offset + tasks.length;
      const nextOffset = tasks.length > 0 && end < pagination.total ? end : null;
      const page = { tasks, ...pagination, nextOffset };
      return { structuredContent: page, content: [{ type: "text", text: JSON.stringify(page) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { isError: true, content: [{ type: "text", text: `Failed to list tasks: ${message}` }] };
    }
  });
}
