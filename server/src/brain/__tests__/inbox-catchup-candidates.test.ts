import { expect, test } from "bun:test";
import { candidateSelector } from "../inbox-catchup-candidates";
import type { ProposedCatchupThread } from "../inbox-catchup-catalogue";
import type { CatchupMessageFacts } from "../inbox-catchup-facts";
import type { CatchupSource } from "../../workbench/inbox-catchup";

test("a short reply in a large inbox keeps its parent decision and exact task evidence", () => {
  const threads = Array.from({length: 64}, (_, index): ProposedCatchupThread => ({
    id: `thread-${index}`, kind: "decision", title: `Approve proposal-${index}`,
    includes: `Decision about proposal-${index}`, excludes: "Other requests", resolves: "Explicit approval",
    reopens: "Revised proposal", files: [], taskIds: [`task-${index}`], bugIds: [], armIds: [],
  }));
  const parent: CatchupSource = {id: "request", subject: "Approve proposal-25", body: "Choose a name.",
    from: "arm", timestamp: "2026-11-09T12:00:00Z", unread: true, mailbox: "inbox", headers: {"message-id": "<original>"}};
  const reply: CatchupSource = {...parent, id: "reply", from: "operator", mailbox: "sent", subject: "", body: "Yes.",
    headers: {"in-reply-to": "<original>"}};
  const facts: CatchupMessageFacts = {taskIds: ["task-9"], bugIds: [], armIds: [], disposition: "evaluate", reason: "", claimReports: []};
  const select = candidateSelector(threads, [parent, reply]);
  expect(select(threads, reply, facts).map(thread => thread.id).sort()).toEqual(["thread-25", "thread-9"]);
  expect(select(threads, {...reply, headers: {}})).toHaveLength(64);
});
