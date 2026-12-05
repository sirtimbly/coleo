// Built-in reports use fixed public text. Other runtime defects require an operator-authored draft.
export const upstreamProblemCodes = ["task-list-lookup", "briefing-bug-id", "other-runtime"] as const;
export type UpstreamProblem = typeof upstreamProblemCodes[number];
export const upstreamProblems: Record<Exclude<UpstreamProblem, "other-runtime">, { title: string; description: string }> = {
  "task-list-lookup": {
    title: "Briefing cannot load tasks listed in arm instructions",
    description: "An arm reported that its instructions listed a task while the briefing's paginated task fetch failed and the context lookup could not retrieve the listed task. Expected both readers to retrieve the task under the same scope.",
  },
  "briefing-bug-id": {
    title: "Investigation briefing uses a task ID for a bug operation",
    description: "An arm reported that a Coleo investigation briefing supplied a task identifier where a bug operation required a verified bug identifier. Expected the briefing to resolve the linked bug or give task-only instructions.",
  },
};
export function isUpstreamProblem(value: unknown): value is UpstreamProblem {
  return upstreamProblemCodes.some(code => code === value);
}

export const UPSTREAM_REPOSITORY = "sirtimbly/coleo";

export type UpstreamReport =
  | { state: "local" | "pending" | "review"; detail: string }
  | { state: "linked"; detail: string; number: number; url: string }
  | { state: "ready"; detail: string; title: string; body: string; needsEditing: boolean };

export function upstreamIssueUrl(report: UpstreamReport): string | undefined {
  const base = `https://github.com/${UPSTREAM_REPOSITORY}/issues`;
  if (report.state === "linked" && Number.isSafeInteger(report.number) && report.number > 0) {
    return `${base}/${report.number}`;
  }
  if (report.state === "ready") return `${base}/new?${new URLSearchParams({ title: report.title, body: report.body })}`;
}
