import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { HttpError } from "../api/middleware/error";
import { isUpstreamProblem, UPSTREAM_REPOSITORY as repo, upstreamProblems, type UpstreamReport } from "../shared/upstream-problems";
import type { Database } from "bun:sqlite";

const api = "https://api.github.com";
const issueNumber = z.number().int().positive();
const releaseVersion = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const publicDraft = z.object({ title: z.string().trim().min(1).max(180), description: z.string().trim().min(1).max(8000) }).strict();

async function readPublicDraft(directory: string | undefined, id: string) {
  if (!directory || !/^[a-zA-Z0-9_-]{1,150}$/.test(id)) return null;
  try {
    const file = await open(join(directory, id + ".json"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > 40_000) throw HttpError.badRequest("Expected a small regular public draft file");
      const parsed = publicDraft.safeParse(JSON.parse(await file.readFile("utf8")));
      if (!parsed.success) throw HttpError.badRequest("Public draft requires a title and description");
      return parsed.data;
    } finally { await file.close(); }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
export async function reportUpstream(db: Database, id: string, options: {
  mode: "stage" | "prepare" | "claim" | "confirm"; number?: number; draftDirectory?: string; request?: typeof fetch;
}): Promise<UpstreamReport> {
  const row = db.query<{ metadata: string; kind: string }, [string]>(
    "SELECT metadata, kind FROM discoveries WHERE id = ?").get(id);
  if (!row) throw HttpError.notFound("Discovery not found");
  const meta = z.record(z.string(), z.unknown()).parse(JSON.parse(row.metadata || "{}"));
  const { upstreamProblem: problem, observedVersion: version, observedCommit: commit } = meta;
  if (!isUpstreamProblem(problem)) throw HttpError.badRequest("This discovery is project-owned");
  const local = (detail: string): UpstreamReport => ({ state: "local", detail });
  if (row.kind === "security_issue") return local("Security discoveries stay local.");
  if (typeof version !== "string" || !releaseVersion.test(version) || typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    return local("Development or unverified runtime. Reproduce on a published Coleo build to report upstream.");
  }

  const tag = `coleo-v${version}`;
  const linked = (number: number): UpstreamReport => ({
    state: "linked", number, detail: `Tracked upstream as ${repo}#${number}.`, url: `https://github.com/${repo}/issues/${number}`,
  });
  const saved = issueNumber.safeParse(meta.upstreamIssue);
  if (saved.success) return linked(saved.data);
  if (options.mode === "stage") {
    return { state: "review", detail: "Select this Coleo discovery to review it for upstream reporting." };
  }

  const template = problem === "other-runtime" ? await readPublicDraft(options.draftDirectory, id) : upstreamProblems[problem];
  const signature = problem === "other-runtime"
    ? createHash("sha256").update(template ? JSON.stringify(template) : id).digest("hex") : problem;
  const key = `${tag}/${commit}/${signature}`;
  if (meta.upstreamAttempt && meta.upstreamAttempt !== key) {
    return local("A submission with different wording is pending. Restore the submitted draft to reconcile it.");
  }
  // Older, unrelated discoveries may have malformed metadata.
  const attemptKey = "json_extract(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END, '$.upstreamAttempt')";
  const existing = () => db.query<{ number: number | null }, [string]>(
    `SELECT json_extract(metadata, '$.upstreamIssue') AS number FROM discoveries WHERE ${attemptKey} = ? LIMIT 1`
  ).get(key);
  const saveIssue = (number: number) => {
    const result = linked(number);
    db.run(`UPDATE discoveries SET metadata=json_set(metadata, '$.upstreamIssue', ?, '$.upstreamReport', json(?))
      WHERE id=? OR ${attemptKey}=?`, [number, JSON.stringify(result), id, key]);
    return result;
  };
  const receipt = existing();
  if (receipt?.number) return saveIssue(receipt.number);

  const request = options.request ?? fetch;
  const github = (path: string) => request(`${api}${path}`, {
    redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Accept: "application/vnd.github+json", "User-Agent": "coleo-upstream-reporter" },
  });
  const json = async (response: Response) => {
    if (!response.ok) {
      const detail = `Upstream GitHub request returned HTTP ${response.status}.`;
      throw HttpError.internal(detail, detail);
    }
    return response.json();
  };
  const release = await github(`/repos/${repo}/releases/tags/${tag}`);
  if (release.status === 404) return local("No published upstream release for the observed version.");
  const published = await json(release);
  if (published.tag_name !== tag || published.draft !== false || !published.published_at) return local("Release has not been published.");
  const revision = await json(await github(`/repos/${repo}/commits/${tag}`));
  if (revision.sha !== commit) return local("The published release points to a different commit.");

  const marker = `coleo-report-${version}-${signature}`;
  const hasSignature = (body: unknown) => typeof body === "string"
    && body.split(/\r?\n/).some(line => line.trim() === `Report signature: ${marker}`);
  if (options.mode === "confirm") {
    const number = issueNumber.parse(options.number);
    const issue = await json(await github(`/repos/${repo}/issues/${number}`));
    if (issue.number !== number || issue.pull_request || !hasSignature(issue.body)) {
      throw HttpError.badRequest("Issue does not match this discovery's public report.");
    }
    return saveIssue(number);
  }
  const matches = await json(await github("/search/issues?" + new URLSearchParams({ q: `repo:${repo} is:issue "${marker}" in:body` })));
  const search = z.object({ incomplete_results: z.boolean(), items: z.array(z.object({ number: issueNumber, body: z.string().nullable() })) }).parse(matches);
  const existingIssue = search.items.find(item => hasSignature(item.body));
  if (existingIssue) {
    db.run("UPDATE discoveries SET metadata=json_set(metadata, '$.upstreamAttempt', ?) WHERE id=?", [key, id]);
    return saveIssue(existingIssue.number);
  }
  if (search.incomplete_results) return local("GitHub duplicate search was incomplete. Retry reporting later.");

  // Browser previews can be canceled. Only an explicit CLI submission claims a signature.
  const pending = (): UpstreamReport => ({
    state: "pending", detail: "A submission is awaiting confirmation. Retry to look up its issue.",
  });
  const prior = existing();
  if (prior) return prior.number ? saveIssue(prior.number) : pending();
  const needsEditing = !template;
  const title = `[${tag}] ${template?.title ?? "Coleo runtime problem"}`;
  const description = template?.description ?? "Describe how to reproduce the problem, what you expected, and what happened.";
  const body = `${description}\n\nObserved Coleo release: ${tag}\nBuild commit: ${commit}\n\nReport signature: ${marker}`;
  if (options.mode === "claim" && !needsEditing) {
    const claimed = db.run(`UPDATE discoveries SET metadata=json_set(metadata, '$.upstreamAttempt', ?)
      WHERE id=? AND ${attemptKey} IS NULL AND NOT EXISTS (SELECT 1 FROM discoveries WHERE ${attemptKey}=?)`, [key, id, key]);
    if (!claimed.changes) return pending();
  }
  return { state: "ready", title, body, needsEditing, detail: "Review the public issue draft on GitHub." };
}
