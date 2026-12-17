---
title: Architecture Overview
description: How Coleo coordinates adaptive AI agents through a shared Brain, Garden, nervous system, and human Observatory.
banner:
  src: /coleo-architecture-octopus-garden-v2.png
  alt: A friendly wide-eyed octopus coordinates agent workshops, a human Observatory, terminal and mail stations, message flow, and durable data through one glowing brass control-plane hub.
  eyebrow: The Octopus Model
  position: center 46%
---

<script setup>
import ArchitectureMap from '../.vitepress/theme/components/ArchitectureMap.vue'
</script>

Coleo coordinates coding agents, called **arms**, as they work together on
a software project. You can follow their progress and guide their work from
any connected client.

## High-Level Architecture

<ArchitectureMap />

The clients and the Brain use the same API. The API stores workspace records
in SQLite and messages in Maildir. It sends commands through the NATS message
broker to Arm Hosts, which run arms in the project workspace and report
activity back through NATS.

These components can share one machine or
[run on different hosts](../guides/cli#where-to-run-each-service).

## System Goals

1. **Coordinate cognitive work** - Multiple arms work on different aspects of a project over time
2. **Preserve shared context** - Arms share discoveries and plans instead of siloed expertise
3. **Enable human oversight** - The human can monitor, guide, and intervene at any time
4. **Support creative autonomy** - Arms can push forward on blocked work when they have conviction

## Key Metaphors

| Metaphor | Meaning |
|----------|---------|
| **Octopus** | The whole system - a central brain coordinating semi-autonomous arms |
| **Brain** | Central coordinator that assigns tasks, manages context, and interfaces with the human |
| **Arms** | General-purpose AI agents whose behavior changes with task classification |
| **Garden** | The shared workspace - code, docs, configs, environments - that arms tend |
| **Observatory** | The web UI where humans observe and configure the system |
| **Nerve System** | Communication layer (MCP, WebSocket, message queues) |

## Design Principles

### 1. Arms Are Not Specialized
Arms are general-purpose and adapt their behavior based on **task classification** (architect, development, QA, PM, etc.). The same arm may behave like an architect for one task and like a QA engineer for the next.

### 2. Progressive Planning
The brain does **not** maintain a static backlog. Instead it progressively determines the **single next task** for an arm at runtime by re-evaluating plan documents, completed tasks, discoveries, and status reports.

### 3. Observable by Default
All activity is logged and visualizable.

### 4. Human-in-the-Loop
Humans provide requirements and decisions; arms execute and report. Critical decisions can still require explicit human approval.

### 5. Client Agnostic
CLI, Web, and gateway-backed email workflows all interact with the same core API and Maildir state.

### 6. Linear, Shared Git Workflow

Multiple arms often work in the same codebase at once. Rather than giving each arm its own worktree or long-lived feature branch, Coleo assumes:

- A **single clone** of the project.
- A shared integration branch (typically named `coleo`) where arms make changes.
- A **mostly linear git history**, with humans in control of commits, rebases, and merges.

The design does not forbid more advanced flows (temporary branches, stashes, or branch-per-feature models). Those can be layered on later. The default is “many arms, one garden, one branch,” with coordination handled through tasks, claims, and proposals rather than Git topology.

## Client Interfaces

- **CLI and TUI** use [the selected API](../guides/workspace-client) for commands
  and queries. The TUI can also receive live updates over WebSocket.
- **Web** uses a [separate web host](./client-server-separation#run-the-web-client)
  to serve the Observatory and forward HTTP and WebSocket traffic to the API.
- **macOS** connects [the native app](./client-server-separation#connect-the-macos-client)
  to the same API.
- **Email** can reach the workspace through a gateway. The API exposes messages
  stored in Maildir through `/api/mail/*`.

## Next Steps

- [Components](./components) - Deep dive into Brain, Arms, Garden, Observatory
- [Server and clients](./client-server-separation) - Connecting clients and Arm Hosts
- [Security and trust boundaries](./security) - Current authentication and execution boundaries
