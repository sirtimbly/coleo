---
title: How planning works
description: Draft your first project plan, get the Brain’s review, and decide which tasks to keep when your goal changes.
---

# How planning works

Give Coleo one outcome and a way to check it. The plan lives in
`.project/plan.md`. You can edit it in your repository or use the web client.

If you ran the [two-agent example](./getting-started#sample-plan), try adding
one requirement: “Accept decimal amounts and always print two decimal places.”
Update the sample and expected output too. Then [review the task changes](#decide-what-happens-to-existing-tasks)
to see which work Coleo picked up.

## Create your first plan

1. Open **Plan** in the web client (`/plan`). Coleo opens `.project/plan.md`
   or starts an unsaved draft if the file doesn’t exist. You can start writing
   while the project file list loads. To edit Coleo settings or Brain templates,
   open **Config** (`/config`).
2. Choose **Re-draft Plan → Start from a new goal**. In **Current goal**, say
   what you want to deliver and how you’ll know it works. For example:

   > Build a command-line tool that reads a CSV of expenses and prints totals
   > by category. For the first version, use a local file and verify the totals
   > against a small sample. Leave bank imports out of scope.

3. Choose **Create draft**. The result replaces the text in the editor, but
   neither the saved plan nor the task queue changes. Read the deliverables:
   for this example, you’d expect a sample CSV and a way to check the totals,
   but no bank integration. Edit anything you wouldn’t want an Arm to pick up.
4. Choose **Save & check**. This writes `.project/plan.md` and asks the running
   Brain to check that saved revision and its linked plan documents. You can
   also write the plan yourself and go straight to **Save & check**.

**Plan ready** means the Brain accepted the plan. With automatic task discovery
enabled, it also imports or updates tasks. Choose **Done** to finish, or
**Review task changes** to see what’s in the queue.

If the Brain reports a blocker, choose **Return to editor**. Your changes are
saved, and the review tells you what to fix. Make the correction and choose
**Save & check** again. If the review stays queued, check that the Brain is
running; you can reopen **Last save review** in the editor.

## Revise the plan when the goal changes

Use **Re-draft Plan → Refine this plan** when the outcome is still right but
the steps need work. It starts from the current editor text, including unsaved
edits. For example, add a requirement to handle empty CSV rows before refining
the expense-tool plan.

Use **Start from a new goal** when the outcome itself has changed. Describe
what matters now, including anything to keep or drop. The old plan and files
in the workspace provide context; earlier milestones are not commitments.
Both choices return an editable draft. Neither cancels work from the old plan.

## Decide what happens to existing tasks

Open **Tasks → Review task changes**, or choose **Review task changes** from
the **Plan ready** dialog. The review compares the queue with the accepted plan:

| What you see | What to do |
| --- | --- |
| **Added by the Brain** or **Already matched** | These tasks are already in the queue. There’s no need to add them again. |
| **In the plan, missing from the queue** | Select the option to add all missing tasks if you want them queued. This is useful when automatic discovery is off. |
| **Not mentioned in this plan** | Leave tasks unchecked to keep them. Select only the ones you want to cancel. Active work cannot be cancelled from this review. |

Choose **Apply selected changes** to make those queue changes. If the plan or
queue changed while you were reviewing it, refresh the review before applying.

**Tasks → More → Replace unfinished tasks…** is for a full rebuild. It previews
how many tasks it will permanently delete and recreate. That deletion includes
manual, failed, and cancelled tasks; completed tasks are kept. Finish or release
active work before confirming. The rebuild uses the accepted plan without
rewriting it.

See [Planning Gate](./planning-gate) for how the Brain checks readiness, or
[Task Workflow](./task-workflow) to follow a queued task through completion.
