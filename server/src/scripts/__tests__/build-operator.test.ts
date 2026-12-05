import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseCommit } from "../build-operator";

test("only the clean commit tagged for this version receives a build stamp", () => {
  const cwd = mkdtempSync(join(tmpdir(), "coleo-release-stamp-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    writeFileSync(join(cwd, "package.json"), "{}");
    git("add", "package.json");
    git("commit", "-qm", "fixture");
    expect(releaseCommit("1.2.3", cwd)).toBeNull();
    git("tag", "coleo-v1.2.3");
    expect(releaseCommit("1.2.3", cwd)).toBe(git("rev-parse", "HEAD"));
    expect(releaseCommit("1.2.4", cwd)).toBeNull();
    writeFileSync(join(cwd, "package.json"), "{ }");
    expect(releaseCommit("1.2.3", cwd)).toBeNull();
    git("commit", "-qam", "later");
    expect(releaseCommit("1.2.3", cwd)).toBeNull();
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
