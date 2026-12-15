---
title: Getting started with Coleo
description: Understand the components, choose a client, and set up your first Coleo workspace.
banner:
  src: /coleo-guide-getting-started.png
  alt: An orange octopus welcomes you to a connected underwater workspace.
  eyebrow: First Dive
  position: center 52%
---

# Getting started with Coleo

Coleo coordinates coding agents around a shared project. The central API stores
project state, the Brain plans and coordinates work, and Arm Hosts run agents near
your repository. Choose the interface you prefer: CLI, Python/Textual terminal UI,
Swift/macOS app, or browser. All are clients of the same API.

**Already installed?** Jump to [How planning works](./how-planning-works#create-your-first-plan)
to turn your first goal into a plan and get it checked by the Brain.

Setup always includes the CLI. Its checklist lets you add any combination of the
terminal UI, browser client, and native app.

## Choose your setup

| Your goal | Setup path |
| --- | --- |
| Try Coleo on one machine | **Local**: API, Brain, Arm Host, and your selected client |
| Use an existing Coleo workspace | **Client**: connect to its server |
| Run agents on another machine | **Agent**: add an Arm Host to the existing server |

The operations tool guides you through these choices:

```sh
coleo-ops init
```

See [Set up Coleo](./setup) for installation, credentials, and the complete
walkthrough. If your installed release does not include `coleo-ops`, follow
[manual component installation](./installation) or use the source-checkout
instructions in the setup guide.

## What runs where?

- **API server:** application state, client requests, and live updates.
- **Brain:** a separate process that coordinates the project and uses a model
  provider. Starting the API alone does not start the Brain.
- **Arm Host:** manages OpenCode agent processes and connects over NATS.
- **Client:** displays the workspace and submits your actions. Each client owns
  its connection preferences and authentication settings.

`coleo-ops` coordinates setup and diagnostics. `coleo-install` acquires release
components. Choose your next guide based on what you want to do:

- **Use a workspace:** [Workspace CLI and TUI](./workspace-client) covers `coleo-client`.
- **Manage services:** [Host operator CLI](./cli) covers `coleo-server` and `coleo-agent`.
- **Change Coleo itself:** [Run from source](../development/run-from-source) covers a local checkout.

## Know when it is ready

Setup waits for the central API to report fresh green service checks. A process
starting successfully is only the first step. You can check again at any time:

```sh
coleo-ops doctor --wait
```

The report identifies missing observations, unhealthy services, and planning
blockers. Fix the reported issue and resume setup instead of starting over.

For a quick overview or to explain which settings are in effect:

```sh
coleo-ops status
coleo-ops config show --show-origin
```

These commands discover your workspace from nested directories. Status shows the
selected server and next useful action; configuration inspection explains its
source without exposing credentials.

## Put your plan to work

Start with [How planning works](./how-planning-works) in the web client. Once
the Brain accepts your plan, follow a task from the queue to completion in
[Task Workflow](./task-workflow). When work needs your decision or approval,
open the [Inbox](./inbox).

For container deployment, use the [Docker guide](./docker). For component
boundaries and access controls, see [Components](../architecture/components) and
[Security and trust boundaries](../architecture/security).
