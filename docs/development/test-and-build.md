---
title: Test and build Coleo
description: Choose checks and build commands for the server, terminal client, web workspace, macOS app, or documentation.
---

# Test and build Coleo

Run these commands from the [repository root](./run-from-source#prepare-the-checkout).
Use `mise run setup:all` when a change spans the server, web, and Python workspaces.

## Test a change

| Changed area | Checks |
| --- | --- |
| API, Brain, Arm Host, or operator commands in `server/src/` | `mise run check` for type and shell checks, `mise run test` for the Bun suite |
| CLI or TUI in `clients/python/` | `mise run client:test`, then `mise run client:integration` against the client's fixture server |
| Browser workspace in `clients/web/` | `bun run --cwd clients/web lint` and `mise run web:build` |
| Native client in `clients/macos/` | `mise run client:mac:test` on macOS |

For a focused API test, pass the test file directly to Bun:

```sh
bun test server/src/api/__tests__/arms-spawn-create.test.ts
```

## Build artifacts

| Command | Output |
| --- | --- |
| `bun run build` | Server and operator distribution in `dist/` |
| `bun run web:build` | Browser assets and independent host in `clients/web/dist/` |
| `bun run build:with-web` | Both distributions as separate artifacts |
| `mise run client:mac:build` | Swift development build of the macOS client |

The Bun build doesn't update the installed Python executables.
[Reinstall the checkout as a tool](./terminal-client#install-the-checkout-as-a-tool)
to test those commands on your `PATH`.

## Preview documentation

Run `mise run docs:dev` for live editing. The sidebar lives in
`docs/.vitepress/config.ts`. Before publishing, build the site to check internal
links and preview the generated pages:

```sh
mise run docs:build
mise run docs:preview
```
