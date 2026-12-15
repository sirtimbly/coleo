---
title: Try Coleo with two agents
description: Install Coleo locally, give two coding agents a shared Markdown plan, and check their work in a small Git repository.
banner:
  src: /coleo-guide-getting-started.png
  alt: An orange octopus welcomes you to a connected underwater workspace.
  eyebrow: First project
  position: center 52%
---

# Try Coleo with two agents

Build a small command-line tool that totals expenses by category. Give Coleo
one plan with two independent tasks: write the program and prepare a sample
that proves it works. You'll see which agent claims each task, where to answer
questions, and how to check the result yourself.

This walkthrough runs everything on **one machine**. If you're joining an
existing project, [connect to its server](./setup#connect-to-an-existing-server) instead.

## 1. Install Coleo {#install-coleo}

You'll need macOS or Linux (glibc), Git, Bash, curl, and Python 3 for the sample
program. Install [OpenCode](https://opencode.ai/docs/) and connect a model
provider first. Check that `opencode models` lists a model you can use.

Coleo's coordinator, the **Brain**, also needs model access. Have your provider
key ready for setup. The Brain and the agents make real model calls that may
incur charges.

For **Coleo 1.0.0**, run this in a terminal:

```sh
curl --proto '=https' --proto-redir '=https' -fsSL \
  https://github.com/sirtimbly/coleo/releases/download/coleo-v1.0.0/install.sh \
  | bash -s -- install ops --version 1.0.0
export PATH="$HOME/.local/bin:$PATH"
```

This installs the setup tool for your user. It will install the remaining
components when you confirm setup. If the [release assets](https://github.com/sirtimbly/coleo/releases)
aren't available yet, use the [source setup](../development/run-from-source#run-the-setup-wizard-from-source).

## 2. Give the agents a shared plan {#sample-plan}

Start in a new directory so you can inspect exactly what the agents change.
Copy this block into the same terminal:

```sh
mkdir coleo-expenses
cd coleo-expenses
git init
printf '.coleo/\n.env\n' > .gitignore
mkdir .project
cat > .project/plan.md <<'PLAN'
# Expense totals

Build a Python 3 command-line tool using only the standard library.
Input is a CSV with headers category,amount and valid whole-dollar amounts.
Output one line per category in alphabetical order, formatted as category: total.

## First version
- [ ] Write expenses.py. Read the CSV path from the first argument, sum amounts by category, and print the totals.
- [ ] Create sample.csv with rows food,4 then travel,10 then food,3. Write expected.txt with the two expected output lines. This task is independent of the program.

Done when python3 expenses.py sample.csv prints exactly the contents of expected.txt.
PLAN
```

The two tasks share a specification but touch different files. That gives the
agents room to work in parallel without needing separate prompts.

## 3. Start the workspace {#start-workspace}

From `coleo-expenses`, run:

```sh
coleo-ops init --role local --clients web --workspace "$PWD" --connection expenses
```

1. Enter the Brain's provider, model, and key. Confirm the workspace points to
   `coleo-expenses`, then apply the settings.
2. When setup prints **Connect your web client**, open a second terminal.
   Run `export PATH="$HOME/.local/bin:$PATH"` there, then copy the launch
   command from the wizard. Open the URL it prints and leave that terminal running.
3. If prompted for the Coleo API key, copy `values.apiKey` from the
   `operator.json` file named by the wizard into **Settings → API Key**.
   This key connects your browser to Coleo. It is separate from the model key.
4. Choose **Continue with this workspace** if asked. Return to the first
   terminal and confirm that the workspace loaded. Wait for **Setup complete**.
   If a check fails, [find the next step](#if-you-get-stuck).

**What to look for:** In the browser, open **Tasks**. The Brain reads
`.project/plan.md` and prepares the queue. Look for work covering both the
program and the sample. If the queue is empty, open **Config → Open project
plan**, choose **Save & check**, then **Review task changes** to add any
missing tasks. [How planning works](./how-planning-works) explains the review.

## 4. Start two agents {#start-agents}

Coleo calls each coding agent an **arm**. The local **Arm Host** that setup
started can run both of them.

1. Open **Arms → Spawn Arm**. Select your local host and name the arm `atlas`.
2. Choose a provider and model available through OpenCode. Select **Spawn Arm**.
3. Repeat with the name `nova`. You can use the same model for both.

Go back to **Tasks**. A task moves from `pending` to `claimed` when an arm
takes it, then to `in_progress` as work begins. Look at the owner and open
the task to read its discussion. The agents choose from available work, so
either can take either task. A fast agent may finish before the second starts.

If a task needs your input, open **Inbox → Action threads**. For example, if
an agent asks how to sort the output, choose **Resolve blocker**, enter
“Sort alphabetically by category,” then **Record decision and resume**.
If you see an approval request, check the files before accepting the work.

## 5. Check the result {#check-result}

Once both sets of files exist, run these commands in the first terminal:

```sh
git status --short
cat expected.txt
python3 expenses.py sample.csv
```

The expected file and the program should both show:

```text
food: 7
travel: 10
```

The repeated `food` row checks that the program adds amounts rather than
keeping only the last value. If the results differ, open the relevant task
and share the actual output in its discussion.

## 6. Stop the trial {#stop-trial}

Stop both agents from **Arms**, then press **Ctrl+C** in the web terminal.
In the first terminal, from `coleo-expenses`, stop the background services:

```sh
coleo-server brain stop
coleo-agent stop
coleo-server stop
```

Your plan, files, and workspace state remain on disk.

## If you get stuck

| What you see | What to check |
| --- | --- |
| **Setup incomplete** | Run `coleo-ops doctor --wait` in the project directory. Fix the reported issue, then run `coleo-ops init --resume`. |
| No host in **Spawn Arm** | Run `coleo-client agents`. If the list is empty, [check the host service](./cli#diagnose-a-missing-host). |
| Model access check failed | Check OpenCode's credentials for the selected model on the Arm Host. The Brain's key doesn't configure OpenCode. |
| `planning_blocked` | Read the reason in **Config**, update the plan, and choose **Save & check**. [How the planning gate works](./planning-gate). |

## Try your own project

Start with one outcome you can verify and two pieces of work that can proceed
independently. [Write or revise the plan](./how-planning-works), [track task
progress](./task-workflow), and [respond to review requests](./inbox).
For another machine or a different client, use the [setup wizard](./setup).
