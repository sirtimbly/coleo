import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const completedTurn = z.object({
  type: z.literal("turn.completed"),
  usage: z.object({ input_tokens: z.number().int().nonnegative(), output_tokens: z.number().int().nonnegative() }),
});
export class CodexCliError extends Error {}

interface CodexBrainResult {
  answer: string;
  usage?: { model: string; inputTokens: number; outputTokens: number };
}

// Only pass the local login, executable lookup and network settings. In particular,
// Codex must never inherit an API credential or alternate model-provider endpoint.
function loginEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["HOME", "USERPROFILE", "PATH", "CODEX_HOME", "TMPDIR", "TEMP", "SystemRoot",
    "XDG_CONFIG_HOME", "XDG_DATA_HOME", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function run(args: string[], cwd: string, env: NodeJS.ProcessEnv, input: string, signal: AbortSignal): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile("codex", args, { cwd, env, signal, killSignal: "SIGKILL", maxBuffer: 8_000_000 },
      (error, stdout, stderr) => {
        if (signal.aborted) return reject(signal.reason);
        if (!error) return resolve({ stdout, stderr });
        // CLI output can contain prompt text. Surface only the category of failure.
        const diagnostics = stdout + stderr;
        let detail = "Codex CLI failed. Check the local installation and ChatGPT sign-in.";
        if (error.code === "ENOENT") detail = "The server could not find codex on PATH.";
        else if (error.killed) detail = "Codex CLI timed out or exceeded its output limit.";
        else if (/rate.limit|usage.limit|quota|too many requests|429/i.test(diagnostics)) {
          detail = "The Codex usage limit was reached. Try again after the limit resets.";
        } else if (/login|log in|sign in|authenticat|401/i.test(diagnostics)) {
          detail = "Sign in with ChatGPT using codex login under the account running the server.";
        }
        reject(new CodexCliError(detail));
      });
    child.stdin?.on("error", error => {
      // Early exits (missing login, invalid flags) close the pipe before reading it.
      if ((error as NodeJS.ErrnoException).code !== "EPIPE") child.kill("SIGKILL");
    });
    child.stdin?.end(input);
  });
}

export async function runCodexBrain(system: string, content: string, model: string, schema?: object,
  signal = AbortSignal.timeout(120_000)): Promise<CodexBrainResult> {
  const directory = await mkdtemp(join(tmpdir(), "coleo-brain-codex-"));
  try {
    const args = ["exec", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check", "--sandbox", "read-only",
      "-c", 'forced_login_method="chatgpt"', "-c", 'model_provider="openai"', "-c", 'approval_policy="never"',
      "-c", 'web_search="disabled"', "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins",
      "--disable", "hooks", "--disable", "multi_agent", "--disable", "browser_use", "--disable", "computer_use", "--json"];
    args.push("-c", "developer_instructions=" + JSON.stringify(system));
    if (model) args.push("--model", model);
    if (schema) {
      const path = join(directory, "response-schema.json");
      await writeFile(path, JSON.stringify(schema), { mode: 0o600 });
      args.push("--output-schema", path);
    }
    // Pass user content through stdin so it never appears in the process list. Read the final
    // answer separately from diagnostics and progress events.
    const output = join(directory, "answer.json");
    args.push("--output-last-message", output, "-");
    const env = loginEnvironment();
    const status = await run(["login", "status"], directory, env, "", signal);
    if (!/^Logged in using ChatGPT\s*$/im.test(status.stdout + "\n" + status.stderr)) {
      throw new CodexCliError("Brain inference requires a ChatGPT login. Run codex login under the account running the server.");
    }
    const { stdout: events } = await run(args, directory, env, content, signal);
    const answer = await readFile(output, "utf8").catch(() => "");
    if (!answer.trim()) throw new CodexCliError("Codex CLI returned no answer.");
    for (const line of events.split("\n").reverse()) {
      if (!line.trim()) continue;
      let event: unknown;
      try { event = JSON.parse(line); }
      catch { continue; }
      const turn = completedTurn.safeParse(event);
      if (turn.success) return { answer, usage: { model: model || "codex-cli default",
        inputTokens: turn.data.usage.input_tokens, outputTokens: turn.data.usage.output_tokens } };
    }
    return { answer };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
