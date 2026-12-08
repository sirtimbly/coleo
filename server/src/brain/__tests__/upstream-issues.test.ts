import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "bun:sqlite";
import { reportUpstream } from "../upstream-issues";

let db: Database;
const commit = "a".repeat(40);
const tag = "coleo-v1.2.3";
const marker = "Report signature: coleo-report-1.2.3-task-list-lookup";

beforeEach(() => {
  db = new Database(":memory:");
  db.run("CREATE TABLE discoveries (id TEXT PRIMARY KEY, kind TEXT, metadata TEXT, details TEXT)");
  db.run("INSERT INTO discoveries VALUES ('legacy','other','invalid JSON','old observation')");
});
afterEach(() => db.close());

function insert(id: string, metadata: Record<string, unknown> = {}, kind = "potential_blocker") {
  db.run("INSERT INTO discoveries VALUES (?,?,?,'private project name and task IDs')", [id, kind, JSON.stringify({
    upstreamProblem: "task-list-lookup", observedVersion: "1.2.3", observedCommit: commit, ...metadata,
  })]);
}
function github(options: { draft?: boolean; commit?: string; draftDirectory?: string } = {}) {
  let visible = false;
  let requests = 0;
  const request: typeof fetch = Object.assign(async (url: RequestInfo | URL, init?: RequestInit) => {
    requests++;
    const path = new URL(String(url));
    expect(path.hostname).toBe("api.github.com");
    expect(init?.method ?? "GET").toBe("GET");
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    if (path.pathname.endsWith("/releases/tags/" + tag)) return Response.json({ tag_name: tag, draft: options.draft ?? false, published_at: "2026-01-01" });
    if (path.pathname.endsWith("/commits/" + tag)) return Response.json({ sha: options.commit ?? commit });
    if (path.pathname.endsWith("/issues/42")) return Response.json({ number: 42, body: marker });
    if (path.pathname.endsWith("/issues/43")) return Response.json({ number: 43, body: "different bug" });
    expect(path.pathname).toBe("/search/issues");
    return Response.json({ incomplete_results: false, items: visible ? [{ number: 42, body: marker }] : [] });
  }, { preconnect: fetch.preconnect });
  return {
    run: (id: string, mode: "prepare" | "stage" | "claim" | "confirm" = "prepare", number?: number) =>
      reportUpstream(db, id, { mode, number, request, draftDirectory: options.draftDirectory }),
    requests: () => requests, publishSearchResult: () => { visible = true; },
  };
}

test("Brain staging and ineligible discoveries stay on the instance", async () => {
  const git = github();
  insert("project", { upstreamProblem: undefined });
  await expect(git.run("project")).rejects.toThrow("project-owned");
  insert("dev", { observedCommit: null });
  insert("security", {}, "security_issue");
  insert("release");
  expect((await git.run("dev")).state).toBe("local");
  expect((await git.run("security")).state).toBe("local");
  expect((await git.run("release", "stage")).state).toBe("review");
  expect(git.requests()).toBe(0);
});

test("only a published release at the observed commit qualifies", async () => {
  insert("issue");
  for (const config of [{ draft: true }, { commit: "b".repeat(40) }]) {
    expect((await github(config).run("issue")).state).toBe("local");
  }
});

test("opening and abandoning a browser draft keeps it available and excludes private evidence", async () => {
  const git = github();
  insert("private-id");
  const draft = await git.run("private-id");
  expect(draft.state).toBe("ready");
  if (draft.state !== "ready") throw new Error(draft.detail);
  expect(draft.body).toContain(tag);
  expect(draft.body).toContain(commit);
  expect(draft.body).toContain(marker);
  expect(JSON.stringify(draft)).not.toContain("private");
  expect(await git.run("private-id")).toEqual(draft);
  git.publishSearchResult();
  expect(await git.run("private-id")).toMatchObject({ state: "linked", number: 42 });
});

test("concurrent gh clients share a claim and confirm the exact public issue", async () => {
  const git = github();
  insert("one"); insert("two");
  const results = await Promise.all([git.run("one", "claim"), git.run("two", "claim")]);
  expect(results.map(r => r.state).sort()).toEqual(["pending", "ready"]);
  await expect(git.run("one", "confirm", 43)).rejects.toThrow("does not match");
  expect(await git.run("one", "confirm", 42)).toMatchObject({ state: "linked", number: 42 });
  expect(await git.run("two")).toMatchObject({ state: "linked", number: 42 });
});

test("a lost or legacy submission stays pending until public search confirms it", async () => {
  insert("issue", { upstreamAttempt: `${tag}/${commit}/task-list-lookup` });
  const git = github();
  expect((await git.run("issue", "claim")).state).toBe("pending");
  git.publishSearchResult();
  expect(await git.run("issue")).toMatchObject({ state: "linked", number: 42 });
});

test("new failure classes open an editable form and can use existing operator-authored drafts", async () => {
  const directory = mkdtempSync(join(tmpdir(), "coleo-upstream-draft-"));
  try {
    insert("private-id", { upstreamProblem: "other-runtime" });
    const git = github({ draftDirectory: directory });
    expect(await git.run("private-id", "claim")).toMatchObject({ state: "ready", needsEditing: true });
    writeFileSync(join(directory, "private-id.json"), JSON.stringify({ title: "Worker stops", description: "Steps on a fresh project." }));
    const draft = await git.run("private-id", "claim");
    expect(draft).toMatchObject({ state: "ready", needsEditing: false });
    expect(JSON.stringify(draft)).toContain("Steps on a fresh project.");
    expect(JSON.stringify(draft)).not.toContain("private");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
