---
title: Host operator CLI
description: Configure and manage the API, Brain, and Arm Host services on the machine running each command.
banner:
  src: /coleo-guide-cli.png
  alt: An orange octopus works at a glowing brass terminal connected to underwater stations.
  eyebrow: Operating Coleo
  position: center 50%
---

<script setup>
import ArchitectureMap from '../.vitepress/theme/components/ArchitectureMap.vue'
</script>

# Host operator CLI

Use this guide when you manage the machines running Coleo. `coleo-server` and
`coleo-agent` manage processes **on the machine where you run the command**.
For a remote host, open a shell there first.

If you want to **spawn an arm, check a task, or read the Inbox**, use the
[Workspace CLI and TUI](./workspace-client). If you're changing Coleo itself,
see [Run from source](../development/run-from-source).

## Where to run each service

You can read tasks and messages with just a client and the API. Start the
**Brain** for automated task coordination. To spawn an arm, you also need a
compatible **Arm Host**.

Each dashed box represents one machine. Clear both checkboxes to see
[a single-machine installation](./setup#run-everything-on-this-machine).
Select either role to move it off the server.

<ArchitectureMap hosts />

New local setups listen on loopback (`127.0.0.1`), which only works on the
same machine. When you [connect a laptop](./setup#connect-to-an-existing-server)
or [add an Arm Host](./setup#add-an-arm-host), use addresses the other machine
can reach. The API key and NATS credentials are separate.

The diagram shows common layouts. You can also split up the server's work.

- **Arm Hosts** can run on the server and on additional workers at the same time.
  Each needs access to its own working directory, tools and provider credentials.
- **The Brain** runs as a separate process. You can start it on another machine
  with access to the API and workspace.
- **NATS** carries commands and status between the API and Arm Hosts. The API can
  start a local broker, or you can point all of them at the
  [same external broker](../architecture/client-server-separation#server-connection-settings).

## Choose the right command

| I want to… | Command | Where to run it |
| --- | --- | --- |
| Set up a new installation | `coleo-ops init` | Each machine you are setting up |
| Check the API process | `coleo-server status` | API host |
| Inspect the Brain's logs | `coleo-server brain logs` | Brain host |
| Start an Arm Host service | `coleo-agent start` | Machine that runs coding agents |
| Check which hosts the API can see | `coleo-client agents` | Any connected client |
| Start one arm on a connected host | `coleo-client arms spawn` | Any connected client |

An **Arm Host** is a service that can run multiple **arms**. Starting the
service makes the host available. Spawning an arm asks the API to run a coding
agent on that host. This distinction applies even when everything runs on one laptop.

## Configure the hosts

For a new installation, follow the [Setup Wizard](./setup). If you installed
[individual components](./installation), use these commands for manual setup.
Skip services already started by the wizard.

On the API host, configure and start the server. Start the Brain here too if it
runs on the same machine:

```sh
coleo-server configure --interactive
coleo-server start
coleo-server status
coleo-server brain start
coleo-server brain status
```

On each Arm Host, configure the connection to the same NATS service as the API.
For the `opencode-api` harness, make sure OpenCode and provider credentials are
available to the account running the service.

```sh
coleo-agent configure --interactive
coleo-agent start
coleo-agent status
```

For API URLs, NATS ports, workspace paths, and runtime directories, see
[Server and client connections](../architecture/client-server-separation).

## Manage a running service

Use `run` to keep a process in the foreground or `start` to launch it in the
background. Choose one mode per service.

| Action | API | Brain | Arm Host |
| --- | --- | --- | --- |
| Run in foreground | `coleo-server run` | `coleo-server brain run` | `coleo-agent run` |
| Read logs | `coleo-server logs` | `coleo-server brain logs` | `coleo-agent logs` |
| Restart | `coleo-server restart` | `coleo-server brain restart` | `coleo-agent restart` |
| Stop | `coleo-server stop` | `coleo-server brain stop` | `coleo-agent stop` |

`coleo-client brain start` and `coleo-client brain stop` send requests to the
selected API. Use `coleo-server brain …` when you need direct control of the
local process, including when the API is unavailable.

## Diagnose a missing host

1. On the client, run `coleo-client doctor` to verify the selected API and
   authentication. Run `coleo-client agents` to list connected hosts.
2. On the missing host, run `coleo-agent doctor` and `coleo-agent logs`.
   Check the NATS address and the host's workspace.
3. On the API host, run `coleo-server doctor` and `coleo-server logs`. Check
   that both services use the same NATS instance.

Once the host appears, [spawn an arm](./workspace-client#spawn-an-arm) from
the client.

## Moving from the original `coleo` command

Migrated commands print a replacement and exit without performing the operation.
Update scripts to use the new executable and check its `--help` for current flags.

| Older command | Current command |
| --- | --- |
| `coleo agent start` (foreground) | `coleo-agent run` |
| `coleo agent status` | `coleo-client agents` for connected hosts; `coleo-agent status` for the local service |
| `coleo arm spawn` | `coleo-client arms spawn` |
| `coleo arms` | `coleo-client arms list --watch` |
| `coleo tasks`, `coleo bugs`, `coleo mail` | `coleo-client tasks`, `coleo-client bugs`, `coleo-client mail` |
| `coleo inbox views`, `coleo inbox validate` | `coleo-client views`, `coleo-client validate` |
| `coleo config`, `coleo status` | `coleo-client config`, `coleo-client status` |

The transitional `coleo` executable still provides local tools such as `coleo init`,
`coleo arm logs`, `coleo mcp serve`, and the [IMAP gateway](./imap-gateway).
Use `coleo --help` on that host to see the installed commands.
