import { expect, mock, test } from "bun:test";
import { openUpstreamReport } from "../upstream-report";
import type { UpstreamReport } from "../../../shared/upstream-problems";

const draft = { state: "ready", title: "A & B", body: "Line one\n# Reproduction", needsEditing: false,
  detail: "Draft ready" } as const;
const issue = { state: "linked", number: 42, url: "https://github.com/sirtimbly/coleo/issues/42", detail: "Tracked" } as const;
const prepare = async (): Promise<UpstreamReport> => draft;

test("browser is the default and prints a usable link even on a headless workstation", async () => {
  const execute = mock((_cmd: string, _args: string[]) => ({ status: null, stdout: null }));
  const output = await openUpstreamReport(false, prepare, execute, "linux");
  expect(execute).toHaveBeenCalledTimes(1);
  const [opener, [url]] = execute.mock.calls[0]!;
  expect(opener).toBe("xdg-open");
  const target = new URL(url!);
  expect(target.origin + target.pathname).toBe("https://github.com/sirtimbly/coleo/issues/new");
  expect(target.searchParams.get("body")).toBe(draft.body);
  expect(target.searchParams.get("title")).toBe(draft.title);
  expect(output).toContain(url!);
});

test("explicit gh uses a local account, passes the body on stdin and returns a receipt", async () => {
  const execute = mock((_cmd: string, args: string[], _body?: string) => ({
    status: 0, stdout: args[0] === "issue" ? issue.url + "\n" : "",
  }));
  const request = mock(async ({ mode }: { mode: string; number?: number }) => mode === "confirm" ? issue : draft);
  expect(await openUpstreamReport(true, request, execute)).toContain(issue.url);
  expect(execute.mock.calls[1]).toEqual(["gh", ["issue", "create", "--repo", "github.com/sirtimbly/coleo",
    "--title", draft.title, "--body-file", "-"], draft.body]);
  expect(request.mock.calls).toEqual([[{mode: "claim"}], [{mode: "confirm", number: 42}]]);
});

test("missing gh and generic drafts open the browser for review", async () => {
  for (const available of [false, true]) {
    const execute = mock((_cmd: string, _args: string[]) => ({ status: available ? 0 : 1, stdout: "" }));
    const request = mock(async () => ({ ...draft, needsEditing: available }));
    await openUpstreamReport(true, request, execute, "darwin");
    expect(execute.mock.calls.map(([cmd]) => cmd)).toEqual(["gh", "open"]);
  }
});

test("an uncertain gh response never starts another submission", async () => {
  const execute = mock((_cmd: string, args: string[]) => ({ status: args[0] === "auth" ? 0 : 1, stdout: "" }));
  await expect(openUpstreamReport(true, prepare, execute)).rejects.toThrow("check GitHub");
  expect(execute.mock.calls.map(([cmd]) => cmd)).toEqual(["gh", "gh"]);
});

test("an existing issue is returned without launching an issue creator", async () => {
  const execute = mock(() => ({ status: 0, stdout: "" }));
  expect(await openUpstreamReport(false, async () => issue, execute)).toContain(issue.url);
  expect(execute).not.toHaveBeenCalled();
});
