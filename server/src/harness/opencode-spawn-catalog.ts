import { setTimeout as delay } from "node:timers/promises";
import type { OpenCodeClient } from "@opencode/client";

/** A healthy HTTP server can still be loading the workspace's provider plugins. */
export async function readSpawnCatalog(client: Pick<OpenCodeClient, "plugin" | "model">, directory: string,
  signal: AbortSignal, requested?: { provider: string; model: string }) {
  const location = { directory };
  const deadline = Date.now() + 5_000;
  // OpenCode's own models command waits up to five seconds for plugin discovery.
  while (!(await client.plugin.list({ location }, { signal })).data.length && Date.now() < deadline) {
    await delay(100, undefined, { signal });
  }
  for (;;) {
    const { data } = await client.model.list({ location, types: ["chat"] }, { signal });
    const ready = requested
      ? data.some(entry => entry.providerID === requested.provider && entry.id === requested.model && entry.enabled)
      : data.some(entry => entry.enabled);
    if (ready || Date.now() >= deadline) return data;
    await delay(200, undefined, { signal });
  }
}
