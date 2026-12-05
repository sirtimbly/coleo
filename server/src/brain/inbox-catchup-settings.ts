import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { CATCHUP_DEFAULTS } from "./inbox-catchup-batching";

export const catchupSettingsSchema = z.object({
  inputBytes: z.number().int().min(100_000).max(4_000_000),
  batchMessages: z.number().int().min(1).max(4096),
}).strict();
export type CatchupSettings = z.infer<typeof catchupSettingsSchema>;

/** Saved operator preferences override environment defaults for subsequent reviews. */
export async function readCatchupSettings(directory: string): Promise<CatchupSettings> {
  try {
    return catchupSettingsSchema.parse(JSON.parse(await readFile(join(directory, "inbox-catchup-settings.json"), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return catchupSettingsSchema.parse({
    inputBytes: Number(process.env.COLEO_INBOX_CATCHUP_INPUT_BYTES ?? CATCHUP_DEFAULTS.inputBytes),
    batchMessages: Number(process.env.COLEO_INBOX_CATCHUP_BATCH_MESSAGES ?? CATCHUP_DEFAULTS.batchMessages),
  });
}
