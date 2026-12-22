import { createHash } from "node:crypto";
import { link, lstat, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { migrateSource } from "./ops-migration";
import { MAX_BYTES, packBundle, unpackBundle } from "./reef-archive";
import { reefResponse } from "./reef-auth";
import type { SourceOptions } from "./ops-migration";

type Snapshot = Awaited<ReturnType<typeof migrateSource>>;
interface ZipExport {
  bundle: string;
  bytes: number;
  digest: string;
  slug?: string;
  records?: Snapshot["records"];
  next: string[];
}

interface ExportOptions extends SourceOptions {
  slug?: string;
  json?: boolean;
}

export function migrationRoute(slug: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error("Expected a workspace slug");
  return `migrations/${slug}`;
}

async function downloadZip(slug: string, path: string, signal: AbortSignal, interactive: boolean) {
  const response = await reefResponse(`${migrationRoute(slug)}/export`, signal, {}, interactive);
  const expected = response.headers.get("x-reef-sha256");
  if (
    !response.body || !expected || !/^[a-f0-9]{64}$/.test(expected) ||
    response.headers.get("content-type") !== "application/zip"
  ) {
    await response.body?.cancel();
    throw new Error("Reef did not return a ZIP backup. Check the workspace version.");
  }
  const hash = createHash("sha256");
  const file = await open(path, "wx+", 0o600);
  let bytes = 0;
  try {
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > MAX_BYTES) throw new Error("Reef backup exceeds 1 GiB");
      hash.update(chunk);
      await file.writeFile(chunk);
    }
    const magic = Buffer.alloc(4);
    await file.read(magic, 0, 4, 0);
    if (magic.readUInt32LE() !== 0x04034b50 || hash.digest("hex") !== expected) {
      throw new Error("Invalid or incomplete Reef backup. Download again.");
    }
    return { bytes, digest: expected };
  } finally {
    await file.close();
  }
}

export async function exportMigration(output: string, options: ExportOptions, signal: AbortSignal): Promise<Snapshot | ZipExport> {
  const { slug } = options;
  const hosted = slug !== undefined;
  if (!output.toLowerCase().endsWith(".zip")) {
    if (hosted) throw new Error("Specify a new .zip file for a Reef export");
    return migrateSource(options, output);
  }
  if (hosted && (options.dir || options.workspace || options.dbPath)) {
    throw new Error("Choose a Reef --slug or a local source, not both");
  }
  const path = resolve(output);
  const stage = await mkdtemp(join(dirname(path), ".coleo-export-"));
  try {
    const archive = join(stage, "archive");
    const bundle = join(stage, "bundle");
    const source = hosted ? undefined : await migrateSource(options, bundle);
    const info = hosted
      ? await downloadZip(slug, archive, signal, !options.json && !!process.stdin.isTTY && !!process.stderr.isTTY)
      : await packBundle(bundle, archive, "zip");
    signal.throwIfAborted();
    // Publish only a complete archive, without ever replacing an existing destination.
    await link(archive, path);
    return {
      bundle: path,
      slug,
      records: source?.records,
      ...info,
      next: ["Keep this unencrypted backup private. Use migrate restore or migrate reef to import it."],
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function withBundle<T>(path: string, run: (bundle: string) => Promise<T>): Promise<T> {
  const source = await lstat(path);
  if (source.isDirectory()) return run(path);
  if (!source.isFile()) throw new Error("Expected a backup file or directory");
  const stage = await mkdtemp(join(tmpdir(), "coleo-restore-"));
  try {
    const bundle = join(stage, "bundle");
    const expected = /-([a-f0-9]{64})\.(?:zip|coleo)$/i.exec(path)?.[1]?.toLowerCase();
    await unpackBundle(path, bundle, expected);
    return await run(bundle);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
