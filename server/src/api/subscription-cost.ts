import { hostname } from "node:os";
import { credentialMethod, readOpenCodeAuth } from "../harness/opencode-auth";
import { getOpenRouterPricingCatalog, resolveOpenRouterPricing } from "../lib/openrouter-pricing";
import { getArmClient } from "./arm-client-registry";
import type { Database } from "bun:sqlite";
import type { OpenRouterPricingEstimate } from "../lib/openrouter-pricing";

export interface ArmPricingContext {
  provider: string | null;
  model: string | null;
  host: string | null;
  agentId: string | null;
  harness: string;
}

const remoteAuth = new Map<string, { expires: number; providers: Promise<string[]> }>();

async function hasSubscription(arm: ArmPricingContext, provider: string): Promise<boolean> {
  if (arm.harness !== "opencode-api") return false;
  if (!arm.agentId || arm.host === hostname()) {
    return credentialMethod((await readOpenCodeAuth())[provider]) === "oauth";
  }
  const agentId = arm.agentId;
  let cached = remoteAuth.get(agentId);
  if (!cached || cached.expires < Date.now()) {
    const providers = getArmClient()?.getOpenCodeProviders(agentId, 8000)
      .then(result => result.data?.providers.filter(p => p.connected && p.authMethod === "oauth").map(p => p.id) ?? [])
      .catch(() => []) ?? Promise.resolve([]);
    cached = { expires: Date.now() + 60_000, providers };
    remoteAuth.set(agentId, cached);
  }
  return (await cached.providers).includes(provider);
}

export async function subscriptionRates(db: Database, armId: string): Promise<OpenRouterPricingEstimate | undefined> {
  const arm = db.query<ArmPricingContext & { id: number; subscription: number }, [string]>(
    "SELECT id, agent_id AS agentId, host, harness, provider, model, subscription FROM arm_launch_pricing WHERE arm_id = ?",
  ).get(armId);
  if (!arm?.model || !arm.provider) return;
  if (!arm.subscription) {
    if (!await hasSubscription(arm, arm.provider)) return;
    db.run("UPDATE arm_launch_pricing SET subscription = 1 WHERE id = ?", [arm.id]);
  }
  const rates = resolveOpenRouterPricing(await getOpenRouterPricingCatalog(), arm.provider, arm.model);
  // Never apply a delayed host/catalog response to a replacement launch.
  if (db.query("SELECT 1 FROM arm_launch_pricing WHERE id = ?").get(arm.id)) return rates;
}

type TokenCounts = [input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number];

interface MessageCounts {
  session: string | null;
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export function tokenCost([input, output, reasoning, read, write]: TokenCounts, rates: OpenRouterPricingEstimate,
  applyContextTier = true): number {
  const prompt = input + read + write;
  const rate = (applyContextTier && rates.tiers?.find(tier => prompt >= tier.minPromptTokens)) || rates;
  return (input * rate.input + (output + reasoning) * rate.output
    + read * (rate.cacheRead ?? rate.input) + write * (rate.cacheWrite ?? rate.input)) / 1_000_000;
}

/** Match the same launch boundary and checkpoint corrections as the actual token counter. */
export function estimateLaunchCost(db: Database, armId: string, launchTokens: number, recordedTokens: number,
  rates: OpenRouterPricingEstimate): number | null {
  const sessions = new Map<string, TokenCounts>();
  let remaining = recordedTokens;
  let cost = 0;
  const messages = db.prepare<MessageCounts, [string]>(
    `SELECT session_id AS session, input_tokens AS input, output_tokens AS output, reasoning_tokens AS reasoning,
            cache_read_tokens AS cacheRead, cache_write_tokens AS cacheWrite
     FROM arm_message_metrics WHERE arm_id = ? ORDER BY timestamp DESC, id DESC`);
  // Walk back only as far as the launch baseline; older launches may share this arm ID.
  try {
    for (const row of messages.iterate(armId)) {
      if (remaining === 0) break;
      const counts: TokenCounts = [row.input, row.output, row.reasoning, row.cacheRead, row.cacheWrite];
      remaining -= counts.reduce((sum, value) => sum + value, 0);
      if (remaining < 0) return null;
      cost += tokenCost(counts, rates, true);
      if (row.session) {
        const totals = sessions.get(row.session) ?? [0, 0, 0, 0, 0];
        counts.forEach((value, index) => { totals[index] = totals[index]! + value; });
        sessions.set(row.session, totals);
      }
    }
  } finally {
    messages.finalize();
  }
  if (remaining !== 0) return null;
  let missing = launchTokens - recordedTokens;
  if (missing > 0) {
    const checkpoints = db.query<{ session_id: string; token_breakdown: string }, [string]>(
      "SELECT session_id, token_breakdown FROM arm_session_usage WHERE arm_id = ? AND token_breakdown IS NOT NULL",
    ).all(armId);
    for (const checkpoint of checkpoints) {
      const recorded = sessions.get(checkpoint.session_id);
      const counts: TokenCounts = JSON.parse(checkpoint.token_breakdown);
      counts.forEach((value, i) => { counts[i] = Math.max(0, value - (recorded?.[i] ?? 0)); });
      missing -= counts.reduce((sum, value) => sum + value, 0);
      // A cumulative checkpoint has no per-request context length. Use base rates for its unobserved steps.
      cost += tokenCost(counts, rates, false);
    }
  }
  return missing === 0 && Number.isFinite(cost) ? cost : null;
}
