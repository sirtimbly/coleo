---
title: How the Inbox works
description: Find work waiting on your decision, respond to a blocker or approval request, and catch up on project mail.
---

# How the Inbox works

Open **Inbox** in the web client (`/messaging`). It starts on **Action threads**:
the question here is “What needs my decision?” The number **waiting on you**
counts decision rows, not unread messages. Several reminders, or several tasks
waiting on the same answer, can appear in one row.

## Find a decision

Use **Blockers** to see blocked work and planning gates, or **Approvals** to
review completed work. **Mail** appears when an open mail request has no linked
blocker. **Search decisions** matches subjects, task IDs, reasons, and analyzed
mail context. Filter counts update as you type. Use **Raw messages** to search
the original conversations.

The colored label identifies the work, such as a bug, task, or discovery.
The icon beside it shows the action needed. A Brain request can also name
the arm that validated the work or reviewed the blocker. If Coleo cannot
match a review to the current request, it leaves the reviewer off the card.

In a wide pane, select a row to read it beside the queue. The previous and next
buttons follow the filtered list. In a narrow pane, open the row to read and
respond inline.

## Unblock a task

Suppose an Arm is ready to publish a package but needs you to choose a registry.

1. Open the **Blocked work** row. Read the question. Use **Open task** for task
   details or expand **Original messages** to see what the Arm actually asked.
2. Choose **Resolve blocker** and write a decision the Arm can act on, such as
   “Publish to the private registry; this release is for internal testing.”
3. Choose **Record decision and resume**. The decision is recorded on the task,
   and the task returns to the work queue. If the task changed while you were
   typing, cancel the form and review the current request before responding.

If several tasks need the same answer, choose **Apply one decision to several
tasks**. Select only the tasks your answer unblocks, then choose **Resume
selected tasks**. Each task can also be handled on its own.

## Choose the right response

| If the row says… | What to do | What happens |
| --- | --- | --- |
| **Approval requested** | Review the work, then **Approve work → Send approval** or **Request changes → Send changes**. An approval note is optional; requested changes need an explanation. | **Response sent** means the Brain has a response to process. The task may still be waiting for that update. |
| **Planning blocked** | Choose **Open planning gate** to inspect the blocker. If the plan needs an edit, follow [How planning works](./how-planning-works) and use **Save & check**. | The Brain checks readiness again. Archiving a planning notice does not clear the gate. |
| **Decision requested** or **Check conflicting evidence** | Expand **Why this needs attention** and **Original messages** when available. Use **Reply to request** when offered. | The composer opens a reply to the original request. Sending a reply is different from explicitly resuming a blocked task. |

### Bug investigations

In **Review findings**, compare the reported behavior with what the arm
observed. Open the screenshot if one is available. **Full review and task
details** shows the original notes, including technical references.

If the evidence supports the findings, choose **Approve findings** and then
**Send approval** to complete the investigation. If the arm only tested a fix
and you need proof of the original failure, choose **Request changes** and
ask for reproduction steps or a screenshot.

By default, a peer-validated bug investigation finishes without asking you to approve
the findings. Arms can proceed with the fix. The bug stays open until it is resolved,
and the fix follows its own review process.

To review findings yourself, open **Brain → Bug investigations** and turn on
**Require human approval for validated bug investigations**. The setting applies at
the next peer validation. Existing approval requests still need a response.

### Attaching screenshots from an arm

When visual evidence helps, the worker and reviewer can each attach a PNG.
Create `.coleo/run/screenshots/` under the arm's project root. Save a cropped
image there with a unique filename, such as `export-failure-01.png`. Remove
secrets and personal data first. Keep each image under 10 MiB and out of Git.

Pass `screenshot_path` as `.coleo/run/screenshots/export-failure-01.png` to
`complete_task` for the worker or `validate_task` for the reviewer. Coleo
uploads the file before queuing the report. The Inbox can display both
images after the arm shuts down. If the upload fails, retry with a valid file
or omit the screenshot and describe the evidence in words.

## When to analyze mail

Planning blockers, tasks marked as needing human input, and pending work
approvals come from current project state. You can act on them before mail has
ever been analyzed. Planning blockers appear first, ahead of lower-priority work.

Choose **Analyze mail with AI** when you want Coleo to look for decisions in
the correspondence as well. It groups related messages, checks them against
project state, and keeps links to the originals. Opening the Inbox reads the
last analysis; it does not start a model run, mark originals read, or archive
them. If analysis fails, the previous result may still be visible. Check the
original message for the latest wording.

Below the main queue, **Requests needing clarification** holds messages the
analysis could not confidently place, and **Coleo runtime reports** separates
issues with Coleo itself from project decisions. Choose **Include thread
history** to see resolved, informational, or archived threads.

## Read mail or clean up a backlog

Choose **Raw messages** to search conversations, switch among **Inbox**,
**Sent**, and **Archived**, or compose a message. **Project Mail** also opens
the mailbox directly. Reading or archiving a message changes mail state; it
does not approve work or resume a task.

For a large unread backlog, open **Catch me up** in the Inbox mailbox and
choose **Review unread messages**. Expand the preview to see the open
decisions, the originals proposed for archiving, and the ones that will stay.
You can close the panel while the review runs. Only **Apply catch-up** moves
the listed originals to **Archived**. Uncertain originals and new arrivals
stay in the Inbox; tasks, bugs, and file claims are unchanged.

If AI review is unavailable, you can still handle current blockers and use
raw mail. For AI analysis, the API server needs a configured Brain model and
`JEV_API_KEY` or `TYPESAFE_API_KEY`.
