import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { exportMigration, migrationRoute, withBundle } from "./ops-export";
import { migrateSource, restoreMigration, verifyBundle } from "./ops-migration";
import { ask } from "./ops-prompts";
import { packBundle } from "./reef-archive";
import { reefRequest, registerReefAuth } from "./reef-auth";
import type { Command } from "commander";

interface ReefOptions {
  bucket?: string;
  dir?: string;
  slug: string;
  freshOnly?: boolean;
  confirmOverwrite?: string;
  json?: boolean;
}

async function stageOperator(bundle: string, bucket: string, slug: string, freshOnly: boolean, signal: AbortSignal) {
  const endpoint = process.env.AWS_ENDPOINT_URL;
  if (!endpoint || !/^https:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com\/?$/.test(endpoint)) {
    throw new Error("Set AWS_ENDPOINT_URL to the Reef account's HTTPS R2 endpoint");
  }
  const aws = async (...args: string[]) => {
    try {
      return (
        await promisify(execFile)("aws", ["--endpoint-url", endpoint, "--region", "auto", ...args], {
          signal,
          env: { ...process.env, AWS_PAGER: "" },
        })
      ).stdout.trim();
    } catch {
      throw new Error("R2 operation failed. Check AWS CLI, bucket permissions and migration flags before retrying.");
    }
  };
  const count = (prefix: string) =>
    aws(
      "s3api",
      "list-objects-v2",
      "--bucket",
      bucket,
      "--prefix",
      prefix,
      "--no-paginate",
      "--max-keys",
      "1",
      "--query",
      "KeyCount",
      "--output",
      "text",
    );
  if ((await count("migration/flags/")) !== "0" || (await count("control-migrated/")) !== "0") {
    throw new Error("This bucket already has a pending or completed migration");
  }
  if ((await aws("s3", "cp", `s3://${bucket}/control/.migration-v1`, "-")) !== slug) {
    throw new Error("Destination slug does not match this Reef bucket");
  }
  await aws("s3api", "head-object", "--bucket", bucket, "--key", "control/coleo.db");
  const temp = await mkdtemp(join(tmpdir(), "coleo-reef-"));
  try {
    const manifest = await verifyBundle(bundle, temp);
    await writeFile(join(temp, "manifest.json"), JSON.stringify(manifest));
    const id = crypto.randomUUID();
    await aws(
      "s3",
      "cp",
      temp,
      `s3://${bucket}/migration/${id}/`,
      "--recursive",
      "--no-follow-symlinks",
      "--only-show-errors",
    );
    // Publish only after all files arrive. A concurrent upload cannot replace the winner.
    const request = join(temp, "request");
    await writeFile(request, `${slug}/${id}${freshOnly ? "" : "/overwrite"}`);
    await aws(
      "s3api",
      "put-object",
      "--bucket",
      bucket,
      "--key",
      "migration/flags/request",
      "--body",
      request,
      "--if-none-match",
      "*",
    );
    return {
      bucket,
      slug,
      id,
      overwriteConfirmed: !freshOnly,
      records: manifest.records,
      next: ["Restart the workspace in Reef. Verify the active marker and record counts before cutover."],
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

interface MigrationStatus {
  state: string;
  id?: string;
  verified: boolean;
}

async function stageReef(bundle: string | undefined, options: ReefOptions, signal: AbortSignal) {
  const { bucket, slug, confirmOverwrite } = options;
  const freshOnly = Boolean(options.freshOnly);
  const base = migrationRoute(slug);
  const interactive = !options.json && Boolean(process.stdin.isTTY && process.stderr.isTTY);
  if (freshOnly && confirmOverwrite !== undefined)
    throw new Error("Choose --fresh-only or --confirm-overwrite, not both");
  if (bucket) {
    if (!bundle || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
      throw new Error("Provide a bundle and valid R2 bucket");
  } else {
    const status = await reefRequest<MigrationStatus>(`${base}/status`, signal, {}, interactive);
    if (!["idle", "uploading"].includes(status.state)) throw new Error(`Existing migration: ${status.state}`);
  }
  if (!freshOnly) {
    const warning = `This migration will replace all existing Coleo progress in ${slug}.coleo.app on restart, including tasks, notes and messages. Changes will not be merged.`;
    if (confirmOverwrite === undefined && !interactive) {
      throw new Error(`${warning} Use --fresh-only or explicitly confirm with --confirm-overwrite ${slug}.`);
    }
    const answer =
      confirmOverwrite ??
      (await ask(
        `${warning}\nAre you sure? Type "${slug}" to overwrite, or press Enter to cancel:`,
        "",
        false,
        signal,
      ));
    if (answer !== slug) throw new Error("Migration cancelled: workspace name did not match. Nothing was uploaded.");
  }
  if (bucket && bundle) return withBundle(bundle, (dir) => stageOperator(dir, bucket, slug, freshOnly, signal));
  const temp = await mkdtemp(join(tmpdir(), "coleo-upload-"));
  try {
    if (!bundle) {
      const parent = await mkdtemp(join(tmpdir(), "coleo-resume-"));
      bundle = join(parent, "bundle");
      await migrateSource({ dir: options.dir }, bundle);
      console.error(`Private snapshot for resume: ${bundle}`);
    }
    const path = join(temp, "archive");
    const info = await withBundle(bundle, (dir) => packBundle(dir, path));
    const payload = { ...info, freshOnly, confirmOverwrite: freshOnly ? undefined : slug };
    const { id, partSize, urls } = await reefRequest<{ id: string; partSize: number; urls: (string | null)[] }>(
      `${base}/start`,
      signal,
      payload,
    );
    const archive = Bun.file(path);
    for (const [index, url] of urls.entries()) {
      if (url === null) continue;
      if (!/^https:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com\//.test(url))
        throw new Error("Invalid Reef upload destination");
      signal.throwIfAborted();
      const part = archive.slice(index * partSize, (index + 1) * partSize);
      const response = await fetch(url, {
        method: "PUT",
        body: await part.arrayBuffer(),
        headers: { "if-none-match": "*" },
        redirect: "error",
        signal,
      }).catch(() => null);
      // Signed create-only writes make replaying the identical archive safe.
      if (!response || (!response.ok && response.status !== 412))
        throw new Error(
          `Upload interrupted. Resume with coleo-ops migrate resume ${JSON.stringify(bundle)} --slug ${slug}`,
        );
      if (!options.json) console.error(`Uploaded ${index + 1}/${urls.length} parts`);
    }
    const result = await reefRequest<MigrationStatus>(`${base}/complete`, signal, { ...payload, id });
    if (!result.verified || result.id !== id)
      throw new Error(`Migration ${result.state}. Check coleo-ops migrate status --slug ${slug}`);
    return {
      slug,
      id,
      bundle,
      verified: true,
      next: [`Check https://${slug}.coleo.app and remove the private snapshot after verification.`],
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

export function registerMigration(program: Command, signal: AbortSignal): void {
  registerReefAuth(program, signal);
  const migrate = program
    .command("migrate")
    .description("Export or restore local and Reef workspaces");
  migrate.hook("preAction", () => {
    if (program.opts().doctor || program.opts().server)
      throw new Error("Omit --doctor and --server when migrating");
  });
  function emit(result: object & { next?: string[] }) {
    if (program.opts().json) console.log(JSON.stringify({ schemaVersion: 1, ok: true, ...result }));
    else {
      const { next, ...info } = result;
      console.log(JSON.stringify(info, null, 2));
      next?.forEach((step, i) => console.log(`${i + 1}. ${step}`));
    }
  }
  for (const operation of ["plan", "export"]) {
    const command = migrate
      .command(operation)
      .option("--workspace <path>", "Source repository")
      .option("--db-path <path>", "Override the source database path");
    if (operation === "export")
      command
        .argument("<bundle>", "New .zip file or local bundle directory outside the repository")
        .option("--slug <slug>", "Download a hosted Reef workspace as a ZIP using your Reef login")
        .description("Export a private snapshot of SQLite and portable runtime files")
        .action(async (bundle) => emit(await exportMigration(bundle, command.optsWithGlobals(), signal)));
    else
      command
        .description("Inspect the local source and show cutover steps")
        .action(async () => emit(await migrateSource(command.optsWithGlobals())));
  }
  migrate
    .command("restore <bundle>")
    .description("Restore a ZIP or bundle directory into a new --dir")
    .option("--public-api-url <url>", "Destination base URL for uploaded task attachments")
    .action(async (bundle, options) => {
      const target = program.opts().dir;
      if (!target) throw new Error("Specify --dir <new-runtime> for restore");
      const result = await withBundle(bundle, (dir) => restoreMigration(dir, target, undefined, options.publicApiUrl));
      emit({ ...result, next: ["Run coleo-ops init with the restored --dir, then doctor --wait."] });
    });
  migrate
    .command("status")
    .requiredOption("--slug <slug>", "Destination workspace slug")
    .action(async ({ slug }) => {
      const result = await reefRequest<MigrationStatus>(`${migrationRoute(slug)}/status`, signal, {});
      console.log(JSON.stringify(result, null, program.opts().json ? undefined : 2));
    });
  for (const command of ["reef [bundle]", "resume <bundle>"])
    migrate
      .command(command)
      .description("Upload to your coleo.app workspace and restart control")
      .option("--bucket <name>", "Operator-only manual R2 upload instead of WorkOS")
      .requiredOption("--slug <slug>", "Destination workspace slug")
      .option("--fresh-only", "Refuse to replace existing workspace progress at startup")
      .option("--confirm-overwrite <slug>", "Confirm replacement by repeating the exact destination slug")
      .action(async (bundle, _options, command: Command) => {
        emit(await stageReef(bundle, command.optsWithGlobals<ReefOptions>(), signal));
      });
}
