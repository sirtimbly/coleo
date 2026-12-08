import { execFileSync, spawnSync } from "node:child_process";
import { VERSION } from "../version";

// Source runs and ordinary development builds carry no published-release identity.
export function releaseCommit(version: string, cwd: string): string | null {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const head = git("rev-parse", "HEAD");
    if (git("rev-parse", `refs/tags/coleo-v${version}^{commit}`) !== head) return null;
    if (git("status", "--porcelain", "--untracked-files=no")) return null;
    if (git("status", "--porcelain", "--", "server", "package.json", "bun.lock", "tsconfig.json", "bunfig.toml")) return null;
    return head;
  } catch { return null; }
}

if (import.meta.main) {
  const entries = ["index", "server", "agent", "ops"].map(name => `server/src/cli/${name}.ts`);
  const result = spawnSync(process.execPath, ["build", ...entries, "--outdir", "dist", "--target", "bun",
    "--define", `COLEO_BUILD_COMMIT=${JSON.stringify(releaseCommit(VERSION, process.cwd()))}`], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
