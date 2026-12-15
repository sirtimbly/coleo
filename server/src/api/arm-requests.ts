import { z } from "zod";
import { SUPPORTED_HARNESSES } from "../harness/supported";

const profile = z.object({
  name: z.string().min(1),
  template: z.string().optional(),
  harness: z.enum(SUPPORTED_HARNESSES).optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  workdir: z.string().optional(),
});

export const createArm = profile.extend({
  contextBudget: z.number().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

export const spawnArm = profile.partial().extend({
  initialPrompt: z.string().optional(),
  preferAgent: z.boolean().optional(),
  agentId: z.string().optional(),
  recover: z.boolean().optional(),
  allowLocalFallback: z.boolean().optional(),
});

export type CreateArmRequest = z.infer<typeof createArm>;
export type SpawnArmRequest = z.infer<typeof spawnArm>;

// The CLI creates a profile before starting the runtime. Transport controls
// (recovery, fallback, etc.) belong to the command, not the editable form.
export const spawnInputs = z.toJSONSchema(profile.extend(spawnArm.pick({
  initialPrompt: true, agentId: true,
}).shape));

if (import.meta.main) {
  await Bun.write(new URL("../../../clients/python/src/coleo_inbox/spawn-inputs.json", import.meta.url),
    JSON.stringify(spawnInputs, null, 2) + "\n");
}
