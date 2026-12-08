import { createHash } from "node:crypto";
import type { CatchupModel } from "./inbox-catchup-model";
import type { JevCatchupQuery } from "./inbox-catchup-questions";

/** Ignore observation-only timestamps, not message dates or semantic state. */
export function actionFingerprint(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(normalize);
    if (input !== null && typeof input === "object") return Object.fromEntries(Object.entries(input)
      .filter(([key]) => key !== "capturedAt" && key !== "updated_at").sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => [key, normalize(value)]));
    return input;
  };
  return createHash("sha256").update(JSON.stringify(normalize(value))).digest("hex");
}

export interface ActionCache { model: Record<string, unknown>; questions: Record<string, unknown> }

/** Commit this cache only after the entire plan passes the catalogue validators. */
export function cachedActionModels(brain: CatchupModel, query: JevCatchupQuery, previous: ActionCache): {
  brain: CatchupModel; query: JevCatchupQuery; cache: ActionCache;
} {
  const cache: ActionCache = { model: {}, questions: {} };
  return {
    cache,
    brain: async (task, input, schema) => {
      const key = actionFingerprint({ task, input });
      const result = previous.model[key] ?? await brain(task, input, schema);
      const validated = schema ? schema.parse(result) : result;
      cache.model[key] = validated;
      return validated;
    },
    query: async request => {
      const answers: Record<string, unknown> = {};
      const missing: typeof request.questions = {};
      const keys: Record<string, string> = {};
      for (const [id, question] of Object.entries(request.questions)) {
        const key = actionFingerprint({ state: request.state, question });
        keys[id] = key;
        if (previous.questions[key] !== undefined) answers[id] = previous.questions[key];
        else missing[id] = question;
      }
      let model = "cached";
      let usage = { input_tokens: 0, output_tokens: 0 };
      if (Object.keys(missing).length) {
        const response = await query({ ...request, questions: missing }) as {
          model: string; usage: typeof usage; answers: Record<string, unknown>;
        };
        if (!response?.answers || Object.keys(response.answers).sort().join("|") !== Object.keys(missing).sort().join("|")) {
          throw new Error("Action-thread evaluation omitted or added answers; previous threads preserved.");
        }
        Object.assign(answers, response.answers);
        model = response.model; usage = response.usage;
      }
      for (const [id, answer] of Object.entries(answers)) cache.questions[keys[id]!] = answer;
      return { model, usage, answers };
    },
  };
}
