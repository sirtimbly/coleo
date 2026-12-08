import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { createCatchupModel } from "../inbox-catchup-model";

test("Codex inbox uses ChatGPT credentials, validates structured output and stops on CLI failures", async () => {
  const dir = await mkdtemp(join(tmpdir(), "coleo-fake-codex-"));
  const env = { PATH: process.env.PATH, COLEO_INBOX_MODEL_PROVIDER: process.env.COLEO_INBOX_MODEL_PROVIDER,
    COLEO_INBOX_CODEX_MODEL: process.env.COLEO_INBOX_CODEX_MODEL, CODEX_API_KEY: process.env.CODEX_API_KEY };
  const cli = join(dir, "codex");
  try {
    await writeFile(cli, `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "login") { console.error("Logged in using ChatGPT"); process.exit(0); }
const input = JSON.parse(await Bun.stdin.text());
const schema = await Bun.file(args[args.indexOf("--output-schema") + 1]).json();
if (process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY || !args.includes('forced_login_method="chatgpt"') ||
  !args.includes("--ignore-user-config") || !args.includes("read-only") || !args.includes("subscription-model") ||
  schema.properties.ok.type !== "boolean" || !args.includes("-") || !input.input.privateMail) process.exit(1);
if (input.task === "quota") { console.error("usage limit " + input.input.privateMail); process.exit(1); }
await Bun.write(args[args.indexOf("--output-last-message") + 1], input.task === "invalid" ? "broken" : '{"ok":true}');
console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:5,output_tokens:2}}));
`, { mode: 0o700 });
    process.env.PATH = dir + ":" + env.PATH;
    process.env.CODEX_API_KEY = "test-metered-key";
    process.env.COLEO_INBOX_MODEL_PROVIDER = "codex-cli";
    process.env.COLEO_INBOX_CODEX_MODEL = "subscription-model";
    let requests = 0;
    const usage: unknown[] = [];
    const model = createCatchupModel({ directory: dir, onUsage: value => usage.push(value),
      request: Object.assign(async () => { requests++; throw new Error("unexpected metered request"); }, { preconnect: fetch.preconnect }) });
    const analyze = (task: string) => model(task, { privateMail: "private-evidence" }, z.object({ ok: z.boolean() }).strict());
    expect(await analyze("success")).toEqual({ ok: true });
    expect(usage).toEqual([{ model: "subscription-model", inputTokens: 5, outputTokens: 2 }]);
    await expect(analyze("quota")).rejects.toThrow("Codex usage limit");
    await expect(analyze("invalid")).rejects.toThrow("invalid catch-up JSON");
    await writeFile(cli, '#!/bin/sh\necho "Logged in using an API key" >&2\n');
    await expect(analyze("wrong login")).rejects.toThrow("requires a ChatGPT login");
    process.env.COLEO_INBOX_MODEL_PROVIDER = "misspelled";
    await expect(createCatchupModel({ directory: dir })("test", {})).rejects.toThrow("provider must be");
    expect(requests).toBe(0);
  } finally {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
