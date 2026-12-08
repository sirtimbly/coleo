import { runCodexBrain } from "./codex-cli";
import type { BrainModelConfig } from "./model-config";

interface BrainPrompt {
	system: string;
	user: string;
	maxCompletionTokens: number;
	json?: boolean;
	schema?: { name: string; schema: object };
}

export async function requestBrainCompletion(
	config: BrainModelConfig,
	prompt: BrainPrompt,
	options: { signal?: AbortSignal; fetchFn?: (url: string, init: RequestInit) => Promise<Response> } = {},
): Promise<Response> {
	if (config.provider === "codex-cli") {
		const { answer, usage } = await runCodexBrain(prompt.system, prompt.user, config.model, prompt.schema?.schema, options.signal);
		return Response.json({
			choices: [{ finish_reason: "stop", message: { content: answer } }],
			model: usage?.model ?? (config.model || "Codex CLI default"),
			usage: usage && { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens },
		});
	}
	const request = options.fetchFn ?? fetch;
	return request(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
		method: "POST",
		signal: options.signal,
		headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey.trim()}` },
		body: JSON.stringify({
			model: config.model,
			messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
			max_completion_tokens: prompt.maxCompletionTokens,
			response_format: prompt.schema ? { type: "json_schema", json_schema: { ...prompt.schema, strict: true } }
				: prompt.json ? { type: "json_object" } : undefined,
		}),
	});
}
