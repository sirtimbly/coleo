import { z } from "zod";
import { taskPreparationSchema } from "./task-handoff";

const key = z.string().trim().min(1).max(120);
const child = taskPreparationSchema.pick({
	subject: true, description: true, acceptanceCriteria: true, outputs: true, context: true, priority: true,
}).extend({
	key: key.describe("Unique name for this piece within the batch"),
	relation: z.enum(["blocks_parent", "after_parent", "independent"])
		.describe("Whether the original waits for this piece, this piece waits for the original, or neither"),
	depends_on: z.array(key).default([]).describe("Keys of other pieces in this batch that must finish first"),
}).strict();

export const splitTaskSchema = z.object({
	task_id: z.string().trim().min(1).describe("Exact ID of the task you currently own"),
	request_id: key.describe("Stable key for this split; reuse it with identical inputs on retry"),
	tasks: z.array(child).min(1).max(32),
}).strict();

export const splitTaskRequestSchema = splitTaskSchema.omit({ task_id: true }).extend({
	preparedBy: z.string().trim().min(1),
});

export type SplitTaskRequest = z.infer<typeof splitTaskRequestSchema>;
export interface SplitTaskResult {
	parentId: string;
	parentReleased: boolean;
	tasks: Array<{ key: string; id: string; handoffId: string }>;
}
