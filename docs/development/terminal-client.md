---
title: Work on the CLI and TUI
description: Run the Python client from a checkout, test against a selected API, and refresh installed executables.
---

# Work on the CLI and TUI

The Python client lives in `clients/python/`. Its `pyproject.toml` and `uv.lock`
are at the repository root. You can develop against an existing API without
installing the server or web workspace. For everyday commands, use the
[Workspace CLI and TUI](../guides/workspace-client) guide.

## Run your changes directly

From the root of a [trusted checkout](./run-from-source#prepare-the-checkout),
run the client through mise. These commands use the checkout, even if you also
have a release of `coleo-client` on your `PATH`.

```sh
mise run client:sync
mise run client:cli -- arms spawn --help
mise run client:cli -- doctor
mise run client:tui -- tasks
```

Help works offline. Before testing a write, check the endpoint shown by `doctor`.
The development client can use the same saved connections as the installed client.
To target a [local API](./run-from-source#run-the-api-and-brain) for one command:

```sh
COLEO_API_URL=http://127.0.0.1:8080 mise run client:cli -- tasks
```

Without mise, install [uv](https://docs.astral.sh/uv/getting-started/installation/)
and run:

```sh
uv run --locked --no-dev coleo-client modules
uv run --locked --no-dev --extra tui coleo-client tui tasks
```

`--no-dev` lets you test the CLI without the test dependencies, which include
Textual. The `tui` extra adds the full-screen interface and WebSocket support.

## Install the checkout as a tool

Use this when testing the executable from outside the repository. Choose one
profile; both install `coleo-client` and the `coleo-inbox` alias in the same uv
tool environment. Installing CLI-only replaces the TUI-enabled profile.

| Profile | With mise | With uv directly |
| --- | --- | --- |
| CLI and JSON | `mise run setup:cli` | `uv tool install --force --python 3.12 .` |
| CLI and TUI | `mise run setup:tui` | `uv tool install --force --python 3.12 '.[tui]'` |

The installed tool is a snapshot. After editing the source, explicitly rebuild
the package to test the installed commands, even if the version hasn't changed:

```sh
uv tool install --python 3.12 --reinstall-package coleo-inbox '.[tui]'
coleo-client arms spawn --help
```

For CLI-only, replace `'.[tui]'` with `.`. If the command isn't on `PATH`, run
`uv tool update-shell` and reopen the terminal. Use `uv tool uninstall coleo-inbox`
to remove the uv-managed installation.

Next: [run the client tests](./test-and-build#test-a-change).
