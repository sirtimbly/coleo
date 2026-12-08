import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initDatabase } from "../../db";
import { catchupFactsFingerprint, readCatchupFacts } from "../inbox-catchup-facts";

test("checks workspace decisions and unreleased read claims when runtime data lives elsewhere", async () => {
  const root = await mkdtemp(join(tmpdir(), "catchup-workspace-"));
  const runtime = join(root, "runtime");
  const workspace = join(root, "checkout");
  const decisions = join(workspace, ".project", "decisions");
  const decision = join(decisions, "approval.md");
  const previous = process.env.COLEO_PROJECT_DIR;
  const db = await initDatabase(join(runtime, "coleo.db"));
  try {
    process.env.COLEO_PROJECT_DIR = workspace;
    await mkdir(decisions, { recursive: true });
    await writeFile(decision, "Requires human approval: proceed?");
    db.run("INSERT INTO arms (id,name,domain,harness,status) VALUES ('arm','Arm','test','opencode-api','stopped')");
    db.run("INSERT INTO claims (arm_id,file_path,claim_type) VALUES ('arm',?,'read')", [join(workspace, "file.ts")]);
    const facts = () => readCatchupFacts(runtime, [{ id: "notice", mailbox: "inbox", unread: true,
      from: "brain", timestamp: "", subject: "Task Blocked: File Claim Conflict", body: "`file.ts` claimed by Arm (read)" }]);
    const before = facts();
    expect(before.decisionRecords.map(r => r.path)).toEqual([".project/decisions/approval.md"]);
    expect(before.messages.notice?.disposition).toBe("stale_claim_needs_operator");
    await writeFile(decision, "Human approval: granted.");
    expect(catchupFactsFingerprint(facts())).not.toBe(catchupFactsFingerprint(before));
    db.run("UPDATE claims SET released_at = datetime('now')");
    expect(facts().messages.notice?.disposition).toBe("no_operator_action");
  } finally {
    if (previous === undefined) delete process.env.COLEO_PROJECT_DIR;
    else process.env.COLEO_PROJECT_DIR = previous;
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
