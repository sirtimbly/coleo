import { spawnSync } from "node:child_process";
import { UPSTREAM_REPOSITORY, upstreamIssueUrl } from "../../shared/upstream-problems";
import type { UpstreamReport } from "../../shared/upstream-problems";

type ReportRequest = { mode: "prepare" | "claim" } | { mode: "confirm"; number: number };

function run(command: string, args: string[], input?: string) {
  return spawnSync(command, args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
}

export async function openUpstreamReport(
  useGh: boolean,
  request: (input: ReportRequest) => Promise<UpstreamReport>,
  execute: (command: string, args: string[], input?: string) => { status: number | null; stdout: string | null } = run,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  // The operator's workstation owns both the browser and gh's authenticated session.
  const authenticated = useGh && execute("gh", ["auth", "status", "--active", "--hostname", "github.com"]).status === 0;
  const report = await request({ mode: authenticated ? "claim" : "prepare" });
  const url = upstreamIssueUrl(report);
  if (report.state !== "ready" || !url) return [report.detail, url].filter(Boolean).join("\n");

  if (authenticated && !report.needsEditing) {
    const created = execute("gh", ["issue", "create", "--repo", `github.com/${UPSTREAM_REPOSITORY}`,
      "--title", report.title, "--body-file", "-"], report.body);
    const output = created.stdout?.trim();
    const base = `https://github.com/${UPSTREAM_REPOSITORY}/issues/`;
    const suffix = output?.startsWith(base) ? output.slice(base.length) : "";
    if (created.status !== 0 || !/^[1-9]\d*$/.test(suffix) || !Number.isSafeInteger(Number(suffix))) {
      throw new Error("Could not confirm gh created the issue. Run report-upstream again to check GitHub.");
    }
    try {
      await request({ mode: "confirm", number: Number(suffix) });
    } catch {
      return `Created ${output}\nRun report-upstream again to link the issue to this discovery.`;
    }
    return `Created ${output}`;
  }

  const opener = platform === "darwin" ? "open" : platform === "win32" ? "rundll32.exe" : "xdg-open";
  const args = platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  const opened = execute(opener, args).status === 0;
  return [useGh && !authenticated ? "Local gh authentication is unavailable." : "",
    opened ? "Review and submit the draft in your browser." : "Open this draft in your browser to review and submit it.",
    url].filter(Boolean).join("\n");
}
