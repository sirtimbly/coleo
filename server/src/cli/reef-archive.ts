import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import { openPromise } from "yauzl";
import { ZipFile } from "yazl";
import { Database, initDatabase } from "../db";
import { assertFreshControl, digest, predatesWorkspacePause, restoreMigration, ROOTS, verifyBundle } from "./ops-migration";
import type { FileHandle } from "node:fs/promises";

// Both the ZIP and legacy transfer formats are bounded, including expanded data.
export const MAX_BYTES = 1024 ** 3;
const MAX_FILES = 50000;
const MAX_HEADER = 8 * 1024 * 1024;

function safeName(name: string): boolean {
  return (
    name === "manifest.json" ||
    name === "coleo.db" ||
    (ROOTS.some((root) => name.startsWith(`${root}/`)) &&
      name.length <= 1024 &&
      !/[\x00-\x1f\\]/.test(name) &&
      name.split("/").every((part) => part && part !== "." && part !== ".."))
  );
}

async function write(handle: FileHandle, data: Buffer) {
  let offset = 0;
  while (offset < data.length) offset += (await handle.write(data.subarray(offset))).bytesWritten;
}

export async function packBundle(
  bundle: string,
  path: string,
  format: "zip" | "legacy" = "legacy",
): Promise<{ bytes: number; digest: string }> {
  const manifest = await verifyBundle(bundle);
  const names = ["manifest.json", ...Object.keys(manifest.files).sort()];
  if (names.length > MAX_FILES) throw new Error("Migration exceeds 50,000 files");
  const entries: [string, number][] = [];
  let size = 4;
  for (const name of names) {
    if (!safeName(name)) throw new Error("Invalid bundle path");
    const file = await stat(join(bundle, name));
    if (name === "manifest.json" && file.size > MAX_HEADER) throw new Error("Migration manifest too large");
    size += file.size;
    entries.push([name, file.size]);
  }
  const header = Buffer.from(JSON.stringify(entries));
  if (header.length > MAX_HEADER || size + header.length > MAX_BYTES)
    throw new Error("Migration exceeds 1 GiB or header limit");
  if (format === "zip") {
    const zip = new ZipFile();
    const output = createWriteStream(path, { flags: "wx", mode: 0o600 });
    zip.on("error", (error) => output.destroy(error));
    const complete = pipeline(zip.outputStream, output);
    for (const [name, size] of entries) {
      zip.addReadStreamLazy(name, { size, mode: 0o100600, compressionLevel: 1 }, (start) => {
        const file = createReadStream(join(bundle, name));
        file.on("error", (error) => output.destroy(error));
        start(null, file);
      });
    }
    zip.end();
    await complete;
    const bytes = (await stat(path)).size;
    if (bytes > MAX_BYTES) throw new Error("ZIP exceeds 1 GiB");
    return { bytes, digest: await digest(path) };
  }
  // Preserve the original wire format for resumable uploads to existing Reef runtimes.
  const handle = await open(path, "wx", 0o600);
  try {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(header.length);
    await write(handle, length);
    await write(handle, header);
    for (const name of names) {
      for await (const chunk of createReadStream(join(bundle, name))) await write(handle, chunk);
    }
  } finally {
    await handle.close();
  }
  return { bytes: (await stat(path)).size, digest: await digest(path) };
}

async function unpackZip(path: string, directory: string) {
  const zip = await openPromise(path, { strictFileNames: true, validateEntrySizes: true, autoClose: false });
  try {
    if (zip.entryCount > MAX_FILES) throw new Error("Invalid ZIP file count");
    let remaining = MAX_BYTES;
    await mkdir(directory, { mode: 0o700 });
    for await (const entry of zip.eachEntry()) {
      const { fileName: name, uncompressedSize: size } = entry;
      const kind = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (
        !safeName(name) || (kind !== 0 && kind !== 0o100000) || entry.isEncrypted() ||
        !Number.isSafeInteger(size) || size < 0 || size > remaining || (name === "manifest.json" && size > MAX_HEADER)
      ) {
        throw new Error("Invalid ZIP path, file type or size");
      }
      remaining -= size;
      const dest = join(directory, name);
      await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
      const out = await open(dest, "wx", 0o600);
      try {
        let checksum = 0;
        for await (const chunk of await zip.openReadStreamPromise(entry)) {
          checksum = crc32(chunk, checksum);
          await write(out, chunk);
        }
        if (checksum !== entry.crc32) throw new Error("ZIP checksum mismatch");
      } finally {
        await out.close();
      }
    }
  } finally {
    zip.close();
  }
}

export async function unpackBundle(path: string, directory: string, expected?: string): Promise<void> {
  const bytes = (await stat(path)).size;
  if (bytes > MAX_BYTES || (expected !== undefined && expected !== (await digest(path))))
    throw new Error("Invalid migration size or checksum");
  const file = await open(path, "r");
  const scratch = Buffer.alloc(256 * 1024);
  async function read(data: Buffer) {
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data.subarray(offset));
      if (!bytesRead) throw new Error("Truncated migration");
      offset += bytesRead;
    }
  }
  try {
    await read(scratch.subarray(0, 4));
    if (scratch.readUInt32LE() === 0x04034b50) return await unpackZip(path, directory);
    const length = scratch.readUInt32BE();
    if (length > MAX_HEADER) throw new Error("Invalid migration header");
    const header = Buffer.alloc(length);
    await read(header);
    const entries: unknown = JSON.parse(header.toString());
    if (!Array.isArray(entries) || entries.length > MAX_FILES) throw new Error("Invalid file count");
    let remaining = bytes - 4 - length;
    await mkdir(directory, { mode: 0o700 });
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error("Invalid migration entry");
      const [name, size] = entry;
      if (
        typeof name !== "string" ||
        !safeName(name) ||
        !Number.isSafeInteger(size) ||
        size < 0 ||
        size > remaining ||
        (name === "manifest.json" && size > MAX_HEADER)
      )
        throw new Error("Invalid migration path or size");
      remaining -= size;
      const dest = join(directory, name);
      await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
      const out = await open(dest, "wx", 0o600);
      try {
        for (let left = size; left > 0; left -= scratch.length) {
          const chunk = scratch.subarray(0, Math.min(left, scratch.length));
          await read(chunk);
          await write(out, chunk);
        }
      } finally {
        await out.close();
      }
    }
    if (remaining !== 0) throw new Error("Unexpected migration data");
  } finally {
    await file.close();
  }
}

// Direct database opens normally allow local schema extensions. Hosted imports
// may not add triggers, virtual tables or views. Ordinary legacy tables can
// have different column order; restoreMigration checks their structural compatibility.
async function checkHostedSchema(directory: string) {
  const expected = await initDatabase(":memory:");
  const incoming = new Database(join(directory, "coleo.db"), { readonly: true });
  try {
    incoming.exec("PRAGMA trusted_schema=OFF");
    // Match the preceding release's exact trigger set without modifying the incoming archive.
    if (predatesWorkspacePause(incoming)) expected.exec("DROP TRIGGER clear_workspace_pause");
    const objects = (db: Database) =>
      db
        .query(
          `SELECT type,name,sql FROM sqlite_schema WHERE type IN ('trigger','view')
       OR name IN (SELECT name FROM pragma_table_list WHERE type='virtual') ORDER BY type,name`,
        )
        .values();
    if (JSON.stringify(objects(incoming)) !== JSON.stringify(objects(expected)))
      throw new Error("Unexpected hosted schema");
  } finally {
    incoming.close();
    expected.close();
  }
}

if (import.meta.main) {
  const [stage, runtime, checksum, mode] = process.argv.slice(2);
  if (!stage || !runtime || !checksum || !["fresh", "overwrite"].includes(mode ?? ""))
    throw new Error("Invalid request");
  if (mode === "fresh") assertFreshControl(runtime);
  const bundle = join(stage, "bundle");
  await unpackBundle(join(stage, "archive"), bundle, checksum);
  await checkHostedSchema(bundle);
  // Build alongside the live directory. The entrypoint swaps only on success.
  await restoreMigration(bundle, join(stage, "restored"), runtime);
}
