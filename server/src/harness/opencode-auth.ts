import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export function getOpenCodeAuthFilePath(): string {
  return join(process.env.XDG_DATA_HOME || join(process.env.HOME || homedir(), ".local", "share"), "opencode", "auth.json");
}

export async function readOpenCodeAuth(): Promise<Record<string, unknown>> {
  try {
    const auth: unknown = JSON.parse(await readFile(getOpenCodeAuthFilePath(), "utf8"));
    return auth && typeof auth === "object" && !Array.isArray(auth) ? auth as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function credentialMethod(credential: unknown): "oauth" | "api-key" | undefined {
  if (!credential || typeof credential !== "object" || !("type" in credential)) return;
  if (credential.type === "oauth") return "oauth";
  if (credential.type === "api") return "api-key";
}
