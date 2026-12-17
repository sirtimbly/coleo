[![Latest Release](https://img.shields.io/github/v/release/sirtimbly/coleo)](https://github.com/sirtimbly/coleo/releases/latest)
[![Fair Source](https://img.shields.io/badge/license-Fair%20Source-blue.svg)](LICENSE.txt)

# Coleo

Distributed agent orchestration for software development. Coleo is a coordination layer that turns existing agent harnesses into a supervised multi-agent system: a central Brain, persistent state, and an Observatory for visibility.

**[Documentation and self-hosting](https://coleo.dev)** · **[Managed Coleo workspaces at Coleo Reef](https://coleo.app)**

> *Named after Coleoidea, the subclass of intelligent cephalopods that ditched rigid shells for distributed neural architecture.*

## One Control Plane, Three Ways to Work

Coleo is a fully featured application, not a collection of terminal scripts. Shape living plans, inspect execution, manage the agent fleet, and review project activity in the web Observatory—then use the same durable project state from the CLI or full-screen TUI whenever the terminal is the better tool.

### The Observatory

![Coleo web Observatory showing project planning and the canonical living plan editor](docs/public/screenshots/plan%20editor.png)

The web workspace combines editable project documents, task and bug sheets, operational inboxes, dashboards, conversations, agent controls, and the shared Garden in a configurable multi-panel interface.

<table>
  <tr>
    <td width="50%"><img src="docs/public/screenshots/tasks%20screen.png" alt="Coleo task workspace with burndown analytics and task grid"></td>
    <td width="50%"><img src="docs/public/screenshots/arm%20garden.png" alt="Coleo Garden and new Arm controls"></td>
  </tr>
  <tr>
    <td><strong>Plan and inspect execution</strong><br>Move between burndown analytics, live activity, cards, grids, filters, and editable work.</td>
    <td><strong>See and control the fleet</strong><br>Explore the Garden, inspect the Brain and Arms, and choose where new agents run.</td>
  </tr>
</table>

### CLI and TUI

![Coleo CLI showing system health, connected Arms, tasks, and live activity](docs/public/screenshots/coleo-cli.jpg)

The CLI is equally at home in an interactive shell or an automation pipeline: initialize projects, operate services, spawn and prompt Arms, synchronize tasks, search activity, and inspect system health.

![Coleo full-screen TUI showing the Arm navigator, selected Arm details, and live activity](docs/public/screenshots/arm%20tui.png)

The TUI turns that same control plane into a keyboard-driven terminal workspace for navigating the Brain, infrastructure, Arms, discoveries, mail, reports, and live activity.

## Quick Start

The operator tools require the [Bun](https://bun.sh/) runtime (v1.3.14+).

For component installation and configuration, see the [installation guide](docs/guides/installation.md).
The server/Arm Host tools and Python client are installed separately. From a checkout,
`mise run setup:cli` installs `coleo-client`; `mise run setup:tui` adds the terminal workspace.

```bash
# Install Bun + coleo globally (Linux/macOS, no mise required)
curl -fsSL https://raw.githubusercontent.com/sirtimbly/coleo/master/bin/install.sh | bash

# Initialize Coleo in this project (creates ./.coleo/)
coleo init --dir ./.coleo
# Init can generate project-specific ports and write them with an API key to mise.toml

# Terminal 1: start the API server
# If COLEO_NATS_URL is unset, this will auto-start local NATS for you
coleo-server run

# Terminal 2: start the Brain (foreground polling loop)
coleo-server brain run

# Terminal 3: spawn an Arm (headless by default via opencode-api)
coleo-client arms spawn --name explorer --harness opencode-api --workdir /path/on/arm-host/your-repo

# Send a task via mail
coleo-client mail send "Explore the codebase and identify refactoring opportunities"

# Check status
coleo-client status
```

## Docker Quick Start

Run Coleo in a container with SSH access:

```bash
# Copy env file and add your API keys
cp .env.example .env
# Edit .env with your ANTHROPIC_API_KEY, etc.

# Build and start
docker compose up -d

# SSH into the container
ssh -p 2222 coleo@localhost  # password: coleo

# Inside the container:
coleo-server run                    # Start the API server
coleo-server brain run              # Start the Brain

# From a separately installed client connected to that API:
coleo-client arms list
coleo-client status

# View Arm logs (headless mode)
tail -f ~/.coleo/logs/coleo_coder.log
```

Ports:
- **2222**: Coleo SSH
- **3000**: Gitea web UI
- **2223**: Gitea git SSH

## Hosted Coleo

Prefer to use Coleo without operating the infrastructure yourself? [Coleo Reef](https://coleo.app) provides managed private Coleo workspaces, including the Brain, Observatory, storage, routing, and updates.

Coleo remains self-hostable. Visit [coleo.dev](https://coleo.dev) for documentation and deployment guides, or choose [Coleo Reef](https://coleo.app) for the managed experience.

## Architecture

See the [architecture overview on coleo.dev](https://coleo.dev/architecture/overview) or `docs/architecture/overview.md` for detailed system documentation.

```
Human (You)
    │
    ▼
┌─────────┐
│ Maildir │ ◄── himalaya/luk reads this
└────┬────┘
     │
┌────▼────┐
│  Brain  │ ← Polling loop, MCP server
└────┬────┘
     │
┌────┴────┬─────────┐
▼         ▼         ▼
Arm       Arm       Arm
(opencode)(claude)  (aider)
```

## Commands

```bash
coleo init                      # Initialize ./.coleo in the current project
coleo init --dir ~/.coleo       # Optional: use a global directory instead
coleo-server run                # Start API server in foreground
coleo-server start              # Start API server in background
coleo-server brain run          # Start Brain (foreground)
coleo-server brain run --once   # Single poll cycle
coleo-agent run                 # Run an Arm Host in foreground
coleo-client arms spawn -n NAME # Spawn an Arm through the selected API
coleo-client arms list          # List active Arms
coleo-client mail inbox         # View inbox
coleo-client mail send "task"   # Send task to Brain
coleo imap serve                # Start IMAP gateway for mail clients
coleo imap password             # Show/reset IMAP password
coleo-client status             # Selected server status
coleo-client web                # Serve the separately installed web client
coleo mcp serve                 # Run MCP server (for Arms)
coleo mcp inbox                 # Connect a human's interactive agent to the Inbox
```

## Work through your Inbox with an agent

In OpenCode, run **`/coleo:inbox`** or ask: “Check my Coleo Inbox. What decision would
get the most work moving again?” The agent investigates the highest-impact problem
first, using task history and original messages without marking them read. It gives you
one short decision brief at a time. For example:

> **Choose an export format.** The export task is waiting, and two reports depend on it.
> The acceptance checklist calls for spreadsheet import. CSV meets that need but loses
> nested fields. I recommend JSON only if those fields must survive.
> Should I resume the task with “Use CSV and document the flattened columns”?

Accept or edit the proposed answer in chat. The agent checks what’s still blocked
before moving on to the next decision.

**One-time setup:** run these commands in the project where you use OpenCode, with the
`coleo` CLI on your PATH:

```sh
opencode mcp add coleo -- coleo mcp inbox
opencode mcp list
```

**Hosted Coleo:** use this setup instead, replacing the example URL with your API base
URL (without `/api`). Make `COLEO_API_KEY` available in OpenCode's environment. The
quoted placeholder keeps the key out of project configuration.

```sh
opencode mcp add coleo --env COLEO_API_URL=https://coleo.example.com \
  --env 'COLEO_API_KEY={env:COLEO_API_KEY}' -- coleo mcp inbox
opencode mcp list
```

The agent starts a local stdio bridge that calls the configured Coleo API over HTTP.
It uses the project's saved Coleo target and matching operator credentials, falling
back to `http://127.0.0.1:8080` in an unconfigured workspace. Explicit `COLEO_API_URL`
and `COLEO_API_KEY` settings override project defaults.
A hosted connection needs no local Brain, database, or mail directory. The API URL
selects the instance; the working directory gives the agent project context.

**Other MCP clients:** configure command `coleo`, arguments `["mcp", "inbox"]`, and
the same environment variables. Select the `inbox` prompt or ask in plain language.
If `coleo` is already your Arm server, name this connection `coleo-human` and use
`/coleo-human:inbox` in OpenCode. The prompt instructs the agent to get your explicit
authorization before replying, resuming a task, approving work, or requesting changes.
Reviews and replies are queued for Brain processing.

## Harness Modes

Coleo separates “coordination” from “agent UI” via harnesses:

```bash
# Headless (API-driven) harness
coleo-client arms spawn -n worker --harness opencode-api --workdir /path/on/arm-host/repo

# Watch the remote arm's conversation
coleo-client arms watch worker
```

## Local Development

### Prerequisites

- [mise](https://mise.jdx.dev/) for the pinned Bun/Python toolchain
- [uv](https://docs.astral.sh/uv/) for the Python client environment
- [NATS Server](https://nats.io/) with JetStream enabled (optional, for distributed arms and stream-backed events)
- [OpenCode](https://opencode.ai/) CLI (for spawning AI Arms)

This section is for contributors running Coleo from source. For regular usage,
install the operator or client components described in the installation guide.

### Setup

The monorepo keeps the Python client project at the root (`pyproject.toml` and
`uv.lock`), the TypeScript backend under `server/src/`, and the React app under
`clients/web/`. `mise.toml` is the contributor task/toolchain entry point.
The root `bun.lock` covers the server, docs toolchain, and web workspace; do not
create nested lockfiles.

```bash
# Clone and install dependencies
git clone https://github.com/sirtimbly/coleo.git
cd coleo
mise install
mise run setup

# Initialize Coleo (creates ./.coleo directory and database by default)
bun run server/src/cli/index.ts init

# Build the web UI
bun run web:build
```

### Running Locally

```bash
# Start the API server
# If COLEO_NATS_URL is unset, this auto-starts local NATS into ./.coleo/
mise run server

# Start the Brain orchestrator
mise run brain

# Development mode for web UI (hot reload)
mise run web:dev
```

### Available Scripts

| Script                     | Description                          |
| -------------------------- | ------------------------------------ |
| `bun run dev`              | Run CLI commands directly            |
| `bun run brain`            | Start the Brain orchestrator         |
| `bun run check`            | Run shellcheck + TypeScript checks   |
| `bun run typecheck`        | Run TypeScript type checking         |
| `bun run test`             | Run unit tests                       |
| `bun run test:watch`       | Run unit tests in watch mode         |
| `bun run test:integration` | Run quick integration tests          |
| `bun run test:e2e`         | Run full end-to-end regression tests |
| `bun run web:dev`          | Start web UI dev server (hot reload) |
| `bun run web:build`        | Build web UI for production          |
| `mise run client:test`     | Run Python client tests              |
| `mise run client:cli`      | Run the Python Rich/Textual client   |
| `bun run docs:dev`         | Start documentation dev server       |

### Environment Variables

Create a `.env` file in the project root:

```bash
# Required for AI Arms
ANTHROPIC_API_KEY=your-key-here
OPENAI_API_KEY=your-key-here      # Optional

# Shared local endpoint configuration used by the server, Brain, agents, and CLI
COLEO_API_HOST=127.0.0.1          # API bind/client host
COLEO_API_PORT=8080               # API server port
COLEO_API_KEY=your-key-here       # Optional API key for the Observatory/API
COLEO_DB_PATH=./.coleo/coleo.db   # Database location
COLEO_NATS_HOST=127.0.0.1         # Local NATS bind/client host
COLEO_NATS_PORT=4222              # Local NATS client port
COLEO_NATS_HTTP_PORT=8222         # Local NATS monitoring port

# Optional full URL overrides for remote deployments
# COLEO_API_URL=https://coleo.example
# COLEO_NATS_URL=tls://nats.example:4222
```

## Testing

Coleo has three levels of testing:

### Unit Tests

Fast, isolated tests for individual modules.

```bash
# Run all unit tests
bun run test

# Run in watch mode during development
bun run test:watch

# Run tests for a specific module
bun test src/mcp/__tests__/
bun test src/api/__tests__/
bun test src/brain/__tests__/
```

### Integration Tests

Standalone scripts for quick manual verification of specific features. These are **not** run by `test:integration`—they're meant for ad-hoc testing during development.

```bash
# Session isolation test - verifies each Arm gets a unique session
bun run test-session-isolation.ts

# JetStream pattern test - verifies multi-part event subjects work
bun run test-jetstream-pattern.ts

# Task assignment test
bun run test-task-assignment.ts
```

### Regression Tests

Comprehensive test suite that runs scenarios against multiple AI models. Use `test:integration` for quick checks or `test:e2e` for full coverage.

```bash
# Quick regression tests (only scenarios tagged 'quick')
bun run test:integration

# Full regression test suite (all scenarios)
bun run test:e2e

# Run the regression runner directly with options
bun run src/regression/runner.ts --quick
bun run src/regression/runner.ts --scenario session-isolation
bun run src/regression/runner.ts --tag core
```

Regression test results are saved to `~/.coleo/regression-results/`.

### Test Scenarios

Located in `src/regression/scenarios/`. Scenarios tagged `quick` run with `test:integration`.

| Scenario                   | Tags  | Description                                            |
| -------------------------- | ----- | ------------------------------------------------------ |
| `infrastructure-startup`   | quick | Verifies all infrastructure components start correctly |
| `session-isolation`        | quick | Verifies Arms don't share session history              |
| `self-healing-api-restart` | -     | Tests API server recovery after restart                |
| `zombie-arm-detection`     | -     | Tests detection and cleanup of zombie Arms             |
| `simple-task-completion`   | -     | Tests basic task assignment and completion             |
| `arm-recovery`             | -     | Tests Arm crash recovery and session restoration       |

### Writing New Tests

**Unit tests**: Create `*.test.ts` files in `__tests__/` directories alongside source files.

**Integration tests**: Create standalone `test-*.ts` files in the project root. These should be self-contained and clean up after themselves.

**Regression scenarios**: Add new scenarios to `src/regression/scenarios/` following the existing pattern. Export them from `src/regression/scenarios.ts`.

## Gitea (Optional)

For local git collaboration:

```bash
docker compose up -d
open http://localhost:3000
```

## License

Business Source License 1.1 (BSL 1.1). Free for individual use. See [Coleo licensing](https://coleo.dev/licensing) for organizational use.
