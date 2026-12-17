---
title: Workspace CLI and TUI
description: Connect to a running Coleo workspace, read the Inbox, manage arms, and automate tasks with coleo-client.
---

<script setup>
import ArchitectureMap from '../.vitepress/theme/components/ArchitectureMap.vue'
</script>

# Workspace CLI and TUI

Use `coleo-client` to work with a running Coleo server. Commands act on the
**selected API server**, whether it's on your laptop or another machine.
The CLI prints a result and exits by default. The TUI opens a full-screen
terminal workspace using the same connection.

## How the workspace fits together

Your client only needs a connection to the API. The **Brain** uses that same
API to coordinate work. An **Arm Host** runs the coding agents, called **arms**,
where they have access to the project files.

<ArchitectureMap />

When you run `coleo-client arms spawn`, the API sends your request to a
compatible Arm Host through **NATS**, the message broker. The host starts the
arm in its own working directory and reports progress back through NATS.
You can follow that progress in the TUI through the same API connection.

These roles can share one computer. See [where to run each service](./cli#where-to-run-each-service)
to compare layouts.

## Install the client

Follow [Component Installation](./installation) and choose **client** for
terminal commands and JSON, or **tui** for those same commands plus the
interactive workspace. Both provide `coleo-client` and its `coleo-inbox` alias.
You don't need a local database, Bun, or a source checkout to use an installed
terminal client.

Editing the Python client? See [Work on the CLI and TUI](../development/terminal-client).

## Connect to a workspace

Replace the example URL with your server's address. Use `http://127.0.0.1:8080`
only if the API runs on this machine with the default port.

```sh
coleo-client connect https://coleo.example.com --name work --prompt-key
coleo-client doctor
coleo-client tasks --status blocked
```

`connect` checks access before saving and selecting the connection. `doctor`
shows the resolved endpoint, authentication result, and TUI availability.
If the endpoint is unexpected, check `COLEO_API_URL` and `COLEO_CONNECTION`.

```sh
coleo-client connections
coleo-client use work
coleo-client --connection work tasks --json
```

`use` changes the saved selection. `--connection NAME` or `--server URL`
applies to one invocation. Flags take precedence over environment variables,
then saved settings, then defaults. `COLEO_API_KEY` overrides the saved key.
`--profile` selects an Inbox query profile, not a server.

## Work in the terminal

| Task | Command |
| --- | --- |
| Read the Inbox | `coleo-client` or `coleo-client inbox` |
| List available views | `coleo-client views` |
| Browse messages | `coleo-client inbox --facet messages --limit 10` |
| Inspect a conversation | `coleo-client inbox show ID` |
| See task commands | `coleo-client tasks --help` |
| Check bugs or the dashboard | `coleo-client bugs` or `coleo-client dashboard` |
| Open the TUI on Tasks | `coleo-client tui tasks` |
| Start the installed [browser workspace](./installation#browser-client) | `coleo-client web` |

In the TUI, press **Ctrl+O** to choose a module. For Inbox decisions and
replies, see [How the Inbox works](./inbox).

Run `coleo-client tui arms` for the live arm dashboard. Press **N** to spawn,
**Enter** to inspect progress, **1–4** to switch views, **M** to message an arm,
and **X** to stop its session. Press **?** for more controls.

Commands that change data use the selected server too. For example,
`coleo-client tasks sync` reads plans in the server's configured workspace.
Running it inside a different local Git checkout doesn't change that workspace.

## Spawn an arm

Check for a connected Arm Host, then start guided setup:

```sh
coleo-client agents
coleo-client arms spawn
```

In a terminal, the bare command suggests a name, lists available templates and
compatible hosts, and lets you review settings before creation. Choose **Server
defaults** to skip a template. Fresh installations also include **Compact**,
which sets a 64,000-token context budget and inherits the configured model.
The working directory is a path on the **Arm Host**.

To supply some values and still get prompts, add `--interactive`. Without it,
passing spawn options runs the command directly.

```sh
coleo-client arms spawn --interactive --name atlas
```

Use the arm ID from the result in subsequent commands:

```sh
coleo-client arms status atlas
coleo-client arms prompt atlas "Summarize the failing tests"
coleo-client arms watch atlas
```

`arms watch ID` replaces the retired `--terminal tmux` option.
`arms list` prints one snapshot. Use `arms list --watch` for repeated snapshots.
**Ctrl+C** stops watching. If no compatible host appears, ask the operator to
[check the Arm Host service](./cli#diagnose-a-missing-host).

## Use in scripts

Use `--json` for structured output and `--no-input` to explicitly disable spawn
prompts. JSON mode and redirected input or output also disable automatic prompts.
The spawn example below creates and starts an arm.

```sh
coleo-client arms spawn --no-input --name build-01 --workdir /srv/project --json
coleo-client arms list --json
coleo-client arms list --watch --json
```

One-shot arm commands return a versioned JSON object; watch and tail commands
write one JSON object per line. Check the exit code: `0` means success, `1`
indicates an input or request error, and `2` can indicate a partial result or
conflict. If creation succeeded but startup was uncertain, check
`coleo-client arms status ID` before retrying.
