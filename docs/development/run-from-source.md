---
title: Run Coleo from source
description: Set up a Coleo checkout and run the API, Brain, Arm Host, or web client during development.
---

# Run Coleo from source

Use a checkout when you want to change Coleo or test an unreleased version.
To run an installed release on your own machine, start with the
[Setup Wizard](../guides/setup). To work only on the Python client, skip the
server setup and [connect to an existing API](./terminal-client).

## Prepare the checkout

Install [mise](https://mise.jdx.dev/), then run:

```sh
git clone https://github.com/sirtimbly/coleo.git
cd coleo
mise trust
mise install
mise run setup
```

Run the commands on these pages from the repository root. `mise run setup`
installs the Bun dependencies for the server and operator tools. Choose
`mise run setup:all` instead if you also need the web and Python development
environments.

## Run the API and Brain

Initialize the checkout's runtime files, then run both processes in one terminal:

```sh
mise exec -- bun run server/src/cli/server.ts initialize
mise run dev:core
```

The API normally listens at `http://127.0.0.1:8080`. Keep this terminal open
to see logs from both processes. **Ctrl+C** stops the foreground session.
If an installed server already uses that port, stop it or use a different
[API port](../architecture/client-server-separation#server-connection-settings).

For a single process, choose the corresponding command instead:

| Goal | Command |
| --- | --- |
| Run just the API in the foreground | `mise exec -- bun run server/src/cli/server.ts run` |
| Start the API in the background | `mise run server` |
| Stop the background API | `mise exec -- bun run server/src/cli/server.ts stop` |
| Run just the Brain in the foreground | `mise run brain` |
| Run an Arm Host in a separate terminal | `mise run agent` |

The checkout's `mise.toml` sets local NATS ports `4223` and `8223`. Leave
`COLEO_NATS_URL` unset to use project-local NATS. To test arm spawning, run
an Arm Host with OpenCode and a configured provider, then verify the connection
with `coleo-client agents`. See [Host operator CLI](../guides/cli) for the
difference between a host and an arm.

## Run the web client

With the API running, open another terminal at the repository root:

```sh
mise run setup:web
COLEO_API_URL=http://127.0.0.1:8080 mise run web:dev
```

Open `http://localhost:5173`. Vite forwards API and WebSocket requests to
`COLEO_API_URL`. If the server requires a key, enter it in **Settings → API Key**.
To start the API, Brain, and web client together, use `mise run dev:all`
instead of starting `dev:core` and `web:dev` separately.

## Run the setup wizard from source

To try the [two-agent walkthrough](../guides/getting-started) before the
release installer is available, use a checkout with Bun and
[uv](https://docs.astral.sh/uv/getting-started/installation/). From the
checkout root, prepare the web and terminal clients:

```sh
bun install --frozen-lockfile
uv sync --locked --no-dev
export COLEO_SRC="$PWD"
export PATH="$COLEO_SRC/.venv/bin:$PATH"
cd ..
```

Create the [sample project and plan](../guides/getting-started#sample-plan)
in that same terminal. From `coleo-expenses`, replace the `coleo-ops init`
command in [step 3](../guides/getting-started#start-workspace) with:

```sh
bun run "$COLEO_SRC/server/src/cli/ops.ts" init --role local --clients web --workspace "$PWD" --connection expenses
```

In the second terminal, add the checkout's `.venv/bin` directory to `PATH`
before running the printed web command. For later steps, use
`bun run "$COLEO_SRC/server/src/cli/server.ts"` in place of `coleo-server`,
`agent.ts` for `coleo-agent`, and `ops.ts` for `coleo-ops`.

With a linked checkout and no `coleo-install`, selecting web uses the checkout's
web build. If the assets are missing, the wizard runs `bun run web:build` and
creates `<runtime>/bin/coleo-web`. Run the printed
`COLEO_WEB_EXECUTABLE=… coleo-client web` command to launch it.
