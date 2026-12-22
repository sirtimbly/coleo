# Move a local installation to a fresh host

Use Git for the project and `coleo-ops migrate` for the control service's
database and files. Use matching Coleo releases on both ends. A migration
creates a new runtime; it does not merge two databases.

## 1. Inspect and prepare

From your project:

```sh
coleo-ops migrate plan
git status --short
git ls-files .coleo
```

Check the reported runtime, database, checkout commit and record counts.
Use `coleo-ops --dir /path/to/runtime migrate plan` for an explicit runtime.
`plan` and `export` also accept `--workspace` and `--db-path`. Use the same
flags on both commands. Add `--json` for automation.

Review tracked files before pushing. A checkout can include templates but
shouldn't include private mail, credentials, SQLite files, WAL files or
JetStream data. Push the project changes you intend to run remotely, including
any plans and documents referenced by tasks. Git does not transfer uncommitted
changes. Record the commit and check it on the destination.

## 2. Export

Drain active work, stop the local brain, Arm Host and API, and pause mail
delivery and other writers. Leave the source stopped until you choose which
host to keep. SQLite has a consistent snapshot, but the files alongside it
are copied separately.

```sh
coleo-ops migrate export "$HOME/coleo-transfer"
```

For a single file, use a new path ending in `.zip` instead. To export a
running Reef workspace, pause coordination, drain active arms and stop
other writers including mail delivery. Sign in as the workspace owner
and pass the source slug. Hosted export requires a Reef deployment and
Coleo control image with ZIP support.

```sh
# Local runtime
coleo-ops migrate export "$HOME/local.zip"

# Hosted workspace named demo
coleo-ops auth login
coleo-ops migrate export "$HOME/demo.zip" --slug demo
```

The CLI verifies the hosted download checksum before publishing the file.
Existing files are never replaced. Restore a trusted ZIP directly in Reef
or use one of these commands. Directory bundles and original `.coleo`
downloads also work with the CLI.

```sh
coleo-ops --dir "$HOME/new-coleo" migrate restore "$HOME/demo.zip"
coleo-ops migrate reef "$HOME/demo.zip" --slug new-demo --fresh-only
```

Choose a **new path outside Git** on a private disk. Allow space for
two database copies plus the files. Export upgrades only a temporary copy,
includes committed WAL changes and writes SHA-256 checksums. The bundle is
unencrypted: only restore trusted bundles. Custom templates, messages, media
access tokens and user content can contain sensitive data.

- Included: SQLite history and project settings, uploads, mail, inbox action
  threads, arm and brain templates, notes, arm state files and workbench data.
- Recreated: database instance ID, media paths, service credentials and host
  registration. The copy clears common credential settings including IMAP
  passwords, stops arms, releases claims and cancels running/claimed runs.
  Review outstanding task assignments and custom absolute paths after moving.
- Excluded: `.env`, `config.toml`, operator/client settings, MCP runtime,
  caches, logs, queues, locks, binaries, old databases, NATS and Qdrant
  storage. Reconfigure providers, mail, tools and machine-specific settings.
  Historical data present only in JetStream or Qdrant needs separate handling;
  a fresh search index does not recover that data.

## 3A. Self-hosted server

Install the matching components and clone the project into `/srv/project`.
Use a separate new runtime so Git-tracked `.coleo` files cannot collide with
the restore. The parent directory must exist and be writable by the service user.

```sh
# Local machine, with no existing ~/coleo-transfer on the server
scp -r "$HOME/coleo-transfer" user@server:~/

# On the server
cd /srv/project
coleo-ops --dir "$HOME/coleo-runtime" migrate restore "$HOME/coleo-transfer" \
  --public-api-url https://coleo.example.com
coleo-ops --dir "$HOME/coleo-runtime" init --role local --workspace /srv/project
coleo-ops --dir "$HOME/coleo-runtime" doctor --wait
```

Use the destination URL reachable by your clients and arms for `--public-api-url`.
Restore rebuilds task attachment links using this base, falling back to
`COLEO_PUBLIC_API_URL`, then the configured API URL (default `http://127.0.0.1:8080`).
Reef supplies the workspace URL automatically.

Restore verifies files, schema, SQLite integrity and counts before publishing
the runtime. Check that project `.env` and service settings point to the new
directory and do not override `COLEO_DB_PATH` with an old path. Configure
clients using the new server URL and credentials.

## 3B. Reef (coleo.app)

Reef runs the checkout on the Arm Host under `agent/`; the
database belongs to the separate [control image](./cloudflare-split-runtime).

Create or choose your destination in Reef. Connect Git and configure model
credentials. Pause work and mail delivery there before switching. From your
local project, sign in with the workspace owner's verified account:

```sh
coleo-ops auth login
coleo-ops migrate reef "$HOME/coleo-transfer" --slug demo
coleo-ops migrate status --slug demo
```

Omit the bundle argument to export automatically. Keep the printed private
snapshot path for recovery. The interactive command can start device sign-in
itself. Verify the code in your browser. `auth status` checks the signed-in
account, and `auth logout` removes the local session from
`~/.config/coleo/reef-session.json`. Treat this file as a secret.

**Type the exact workspace slug to replace progress.** Press Enter to cancel
before uploading. The remote tasks, notes, messages and other control data
will be replaced, including progress made between approval and activation.
The checkout is separate. Use `--fresh-only` to reject a destination with
existing work. JSON and unattended runs require prior login and either
`--fresh-only` or an explicit `--confirm-overwrite demo` for workspace `demo`.

Reef issues 30-minute upload URLs, verifies part sizes and restarts control.
The control image checks the archive digest, file paths, SQLite schema,
file hashes and record counts before switching. The maximum packed size is
1 GiB and 50,000 files. Allow space for a private copy and the packed upload.
If interrupted, reuse the **same** snapshot and mode:

```sh
coleo-ops migrate resume "$HOME/coleo-transfer" --slug demo
```

`uploading` allows resume. `pending` means the request is published; check
the dashboard and restart control if necessary. `active` with `verified: true`
means the matching import was applied. If `failed`, the previous runtime was
retained; contact the operator to clear the rejected request before retrying.
Only one migration can be activated per workspace.

### Operator-only manual transfer

1. Deploy a control image containing this migration feature. Use a new workspace
   or pause work and mail delivery on the existing destination. Connect the Git
   repository and configure model credentials in Reef.
   Wait for the first control sync (`control/.migration-v1` and `control/coleo.db`).
2. Have the operator look up the dedicated bucket for this project in Reef.
   Use a recent AWS CLI v2 with conditional `put-object` support, a scoped R2
   credential profile and the account's R2 endpoint. Keep credentials out of
   the bundle and shell history.

   ```sh
   export AWS_PROFILE=reef-migration
   export AWS_ENDPOINT_URL=https://ACCOUNT_ID.r2.cloudflarestorage.com
   coleo-ops migrate reef "$HOME/coleo-transfer" --slug demo --bucket BUCKET_NAME
   ```

3. **Confirm the destination.** Type its exact slug when prompted to replace
   existing Coleo progress, including tasks, notes and messages. Press Enter to
   cancel before upload. This replaces the control runtime on the next cold
   start, including changes made after confirmation. It does not merge history
   or replace the Git checkout. For a new workspace, use `--fresh-only` to
   retain the startup check for existing work. Noninteractive and JSON runs
   require `--fresh-only` or explicit `--confirm-overwrite demo` for slug `demo`.
   A pending or completed migration still blocks another upload.

   Save the returned migration ID. The command checks the slug, uploads the
   verified bundle to `migration/ID/`, then creates `migration/flags/request`.
   Success means **staged**. Restart the workspace in Reef. Any cold start
   can apply a pending request. Allow extra startup time for large transfers.
4. The control image checks for existing work unless overwrite was confirmed,
   then restores before services
   start. It publishes `control-migrated/` and then `migration/flags/active`.
   Verify the active marker contains `demo/ID` and the workspace is healthy.
   Later boots and periodic syncs use `control-migrated/`. Keep the active
   marker and use migration-aware control images for subsequent deployments.
   The original `control/` remains available for rollback.

If activation fails, check container logs. Before activation, removing only
`migration/flags/request` and restarting returns to the original control
runtime. Check for partial `control-migrated/` data before attempting a new
upload. After activation, to roll back, stop writes, back up the migrated
prefix, remove the request **first**, then the active marker, and restart.
The old runtime won't include any post-migration changes.

## 4. Verify and switch

Compare the export counts with the restored result or control startup logs.
Check the Git revision, Arm Host registration, one historical task, an
attachment, mail and a small test job. Confirm a restart preserves changes.
Redirect clients and mail to the new host. If reverting to local, stop the
remote services first. Retain the original installation until verified, then
remove private transfer copies (including `migration/ID/` on Reef).
