import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { Database, initDatabase, openDatabase } from "../db";
import { getMigrations } from "../db/migration-catalog";
import { assertDatabaseCompatible, migrateDatabase } from "../db/migration-runner";
import { initMaildir } from "../mail/maildir";
import { resolveApiUrl } from "../network-config";
import { VERSION } from "../version";
import { resolveOpsSelection } from "./ops-inspect";

export const ROOTS = [
  "arms",
  "templates",
  "src/brain/templates",
  "mail",
  "uploads",
  "state/notes",
  "state/arms",
  "state/workbench",
  "workbench",
  "inbox-action-threads",
];
const DB = "coleo.db";
const MANIFEST = "manifest.json";

export interface SourceOptions {
  dir?: string;
  workspace?: string;
  dbPath?: string;
}
interface Inventory {
  tasks: number;
  bugs: number;
  arms: number;
  notes: number;
  messages: number;
}
interface Checkout {
  workspace: string;
  commit?: string;
  dirty?: boolean;
  trackedRuntimeFiles?: number;
}
interface Manifest {
  schemaVersion: 1;
  release: string;
  createdAt: string;
  records: Inventory;
  files: Record<string, string>;
}

function checkout(workspace: string, runtime: string): Checkout {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: workspace,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const result: Checkout = { workspace };
  try {
    result.commit = git("rev-parse", "--verify", "HEAD");
    result.dirty = Boolean(git("status", "--porcelain"));
    result.trackedRuntimeFiles = git("ls-files", "-z", "--", runtime).split("\0").filter(Boolean).length;
  } catch {
    /* The runtime or workspace can live outside Git. */
  }
  return result;
}

function inventory(db: Database): Inventory {
  return db
    .query(
      `SELECT (SELECT count(*) FROM tasks) tasks, (SELECT count(*) FROM bugs) bugs,
    (SELECT count(*) FROM arms) arms, (SELECT count(*) FROM notes) notes,
    (SELECT count(*) FROM messages) messages`,
    )
    .get() as Inventory;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function portableFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(relative: string) {
    const path = join(directory, relative);
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error(`Refusing symlink: ${relative}`);
    if (stat.isFile()) {
      files.push(relative);
      return;
    }
    if (!stat.isDirectory()) throw new Error(`Unsupported file: ${relative}`);
    for (const name of await readdir(path)) {
      if (/^(\.git|\.env($|\.)|\.DS_Store$|tmp$)|\.(lock|pid|sock|key|pem)$/.test(name)) continue;
      await visit(join(relative, name));
    }
  }
  for (const root of ROOTS) {
    let parent = directory;
    for (const part of root.split("/")) {
      parent = join(parent, part);
      if (!(await exists(parent))) break;
      if ((await lstat(parent)).isSymbolicLink()) throw new Error(`Refusing symlink: ${root}`);
    }
    if (await exists(join(directory, root))) await visit(root);
  }
  return files.sort();
}

export async function digest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function copy(source: string, destination: string, file: string) {
  const path = join(destination, file);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await copyFile(join(source, file), path);
}

async function stage<T>(destination: string, build: (temp: string) => Promise<T>): Promise<T> {
  if (await exists(destination)) throw new Error(`Choose a new, nonexistent directory: ${destination}`);
  const temp = await mkdtemp(join(dirname(destination), ".coleo-migration-"));
  try {
    const result = await build(temp);
    if (await exists(destination)) throw new Error("Destination appeared during migration");
    await rename(temp, destination);
    return result;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

function checkDatabase(db: Database) {
  const result = db.query("PRAGMA quick_check").values();
  if (result.length !== 1 || result[0]?.[0] !== "ok") throw new Error("SQLite integrity check failed");
}

async function prepareSnapshot(path: string, output: string): Promise<Inventory> {
  // Only the disposable snapshot may need upgrading from an older local release.
  const db = await initDatabase(path);
  try {
    // Keep the archive standalone. Remove credentials and process bindings only from the copy.
    db.exec(`PRAGMA secure_delete=ON; BEGIN;
      DELETE FROM config WHERE lower(key) LIKE '%password%' OR lower(key) LIKE '%token%'
        OR lower(key) LIKE '%secret%' OR lower(key) LIKE '%api_key%' OR key IN ('database_instance_id','brain_operator_paused','workspace_activity_pause');
      DELETE FROM hosts;
      UPDATE brain_state SET status='stopped', started_at=NULL;
      UPDATE arms SET status='stopped', pid=NULL, port=NULL, agent_id=NULL, host=NULL, session_id=NULL,
        last_heartbeat=NULL, workdir=NULL, current_task_id=NULL, current_task_subject=NULL,
        current_bug_id=NULL, current_bug_title=NULL,
        config=CASE WHEN json_valid(config) THEN json_remove(config,'$.workdir','$.env','$.apiKey') ELSE '{}' END;
      UPDATE arm_state_machine SET state='stopped', current_task_id=NULL, current_task_subject=NULL, last_heartbeat=NULL;
      UPDATE claims SET released_at=datetime('now') WHERE released_at IS NULL;
      UPDATE arm_runs SET status='cancelled', ended_at=datetime('now') WHERE status IN ('claimed','running');
      COMMIT;`);
    checkDatabase(db);
    // initDatabase uses WAL. Materialize all committed migrations and removals
    // into a new standalone file, independent of checkpoint/close timing.
    db.query("VACUUM INTO ?").run(output);
    return inventory(db);
  } finally {
    db.close();
  }
}

export async function migrateSource(
  options: SourceOptions,
  output?: string,
): Promise<{
  runtime: string;
  database: string;
  checkout: Checkout;
  records: Inventory;
  files: number;
  bundle?: string;
  next: string[];
}> {
  const { workspace, config } = await resolveOpsSelection({ timeout: 180, ...options });
  const runtime = workspace.directory;
  const database = resolve(options.dbPath || config.values.dbPath || join(runtime, DB));
  if (!workspace.found) throw new Error(`Source runtime does not exist: ${runtime}`);
  const source = checkout(workspace.workspace, runtime);
  const bundle = output ? resolve(output) : undefined;
  if (bundle && (bundle === runtime || bundle.startsWith(`${runtime}/`))) {
    throw new Error("Keep the private migration bundle outside the source runtime");
  }
  const files = await portableFiles(runtime);
  const db = new Database(database, { readonly: true });
  try {
    if (!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_migrations'").get()) {
      throw new Error("Expected a Coleo database with migration history");
    }
    const records = bundle
      ? await stage(bundle, async (temp) => {
          const scratch = await mkdtemp(join(temp, ".upgrade-"));
          const path = join(scratch, DB);
          db.query("VACUUM INTO ?").run(path);
          const records = await prepareSnapshot(path, join(temp, DB));
          await rm(scratch, { recursive: true });
          const hashes: Record<string, string> = { [DB]: await digest(join(temp, DB)) };
          for (const file of files) {
            await copy(runtime, temp, file);
            hashes[file] = await digest(join(temp, file));
          }
          const manifest: Manifest = {
            schemaVersion: 1,
            release: VERSION,
            createdAt: new Date().toISOString(),
            records,
            files: hashes,
          };
          await writeFile(join(temp, MANIFEST), JSON.stringify(manifest, null, 2), { mode: 0o600 });
          return records;
        })
      : inventory(db);
    return {
      runtime,
      database,
      checkout: source,
      records,
      files: files.length + 1,
      bundle,
      next: [
        ...(source.trackedRuntimeFiles
          ? ["Review tracked runtime files for credentials, databases and broker state before pushing."]
          : []),
        "Push reviewed project changes to Git and connect or clone the repository on the destination.",
        ...(bundle ? [] : ["Drain arms, stop local writers, then run coleo-ops migrate export <private-directory>."]),
        "Copy the private bundle over SSH and run coleo-ops --dir <new-runtime> migrate restore <bundle>, or use migrate reef.",
        "Configure destination credentials and services. Verify record counts and agent readiness before cutover.",
      ],
    };
  } finally {
    db.close();
  }
}

export function assertFreshControl(directory: string): void {
  const path = join(directory, DB);
  const db = openDatabase(path, { readonly: true });
  try {
    if (
      Object.values(inventory(db)).some(Boolean) ||
      db
        .query(
          `SELECT 1 FROM proposals UNION ALL SELECT 1 FROM discoveries
          UNION ALL SELECT 1 FROM uploaded_media UNION ALL SELECT 1 FROM task_comments LIMIT 1`,
        )
        .get()
    ) {
      throw new Error("Migration refused: use a fresh Reef workspace");
    }
  } finally {
    db.close();
  }
}

export async function verifyBundle(bundle: string, destination?: string): Promise<Manifest> {
  const manifest: Manifest = JSON.parse(await readFile(join(bundle, MANIFEST), "utf8"));
  if (manifest?.schemaVersion !== 1 || !manifest.files?.[DB]) throw new Error("Invalid migration manifest");
  const files = [DB, ...(await portableFiles(bundle))];
  if (files.length !== Object.keys(manifest.files).length) throw new Error("Migration file list mismatch");
  for (const file of files) {
    if (!(await lstat(join(bundle, file))).isFile()) throw new Error(`Invalid migration file: ${file}`);
    if (destination) await copy(bundle, destination, file);
    if ((await digest(join(destination || bundle, file))) !== manifest.files[file]) {
      throw new Error(`Migration checksum mismatch: ${file}`);
    }
  }
  return manifest;
}

function rebaseTaskUploads(db: Database, publicApiUrl: string): void {
  const base = new URL(publicApiUrl);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("Expected an HTTP(S) public API URL without credentials, query or fragment");
  }
  const prefix = base.href.replace(/\/+$/, "");
  // Only change attachments backed by a restored upload. Keep unrelated URLs
  // and the rest of each task's context intact, including legacy non-JSON data.
  const links = db.query(`
    SELECT t.id, a.key AS idx, m.id AS uploadId, m.access_token AS token
    FROM tasks AS t, json_each(CASE WHEN json_valid(t.context) THEN t.context END, '$.attachments') AS a
    JOIN uploaded_media AS m ON m.id = json_extract(CASE WHEN a.type='object' THEN a.value END, '$.uploadId')
    WHERE typeof(a.key)='integer'
  `).all() as { id: string; idx: number; uploadId: string; token: string }[];
  const update = db.query("UPDATE tasks SET context=json_set(context, ?, ?) WHERE id=?");
  db.transaction(() => {
    for (const link of links) {
      const url = `${prefix}/uploads/${encodeURIComponent(link.uploadId)}/content?token=${encodeURIComponent(link.token)}`;
      update.run(`$.attachments[${link.idx}].contentUrl`, url, link.id);
    }
  })();
}

// Older portable backups predate workspace holds. Require the entire preceding
// schema before applying just this additive migration to the verified copy.
export function predatesWorkspacePause(db: Database): boolean {
  return !db.query("SELECT 1 FROM _migrations WHERE name='080_workspace_pause'").get();
}

export async function restoreMigration(
  bundle: string,
  target: string,
  finalDirectory?: string,
  publicApiUrl = process.env.COLEO_PUBLIC_API_URL?.trim() || resolveApiUrl(),
): Promise<{ runtime: string; records: Inventory }> {
  const runtime = resolve(target);
  return stage(runtime, async (temp) => {
    const manifest = await verifyBundle(bundle, temp);
    const db = new Database(join(temp, DB), { readwrite: true });
    try {
      db.exec("PRAGMA foreign_keys=ON");
      const migrations = getMigrations();
      if (predatesWorkspacePause(db)) {
        assertDatabaseCompatible(db, migrations.filter((m) => m.name !== "080_workspace_pause"));
        migrateDatabase(db, migrations);
      } else {
        assertDatabaseCompatible(db, migrations);
      }
      checkDatabase(db);
      const records = inventory(db);
      for (const key of Object.keys(records) as (keyof Inventory)[]) {
        if (records[key] !== manifest.records?.[key]) throw new Error(`Migration count mismatch: ${key}`);
      }
      const media = db.query("SELECT id, storage_path FROM uploaded_media").all() as {
        id: string;
        storage_path: string;
      }[];
      for (const row of media) {
        const file = join("uploads", basename(row.storage_path));
        if (!manifest.files[file]) throw new Error(`Missing uploaded media: ${row.id}`);
        db.run("UPDATE uploaded_media SET storage_path=? WHERE id=?", [join(finalDirectory ?? runtime, file), row.id]);
      }
      if (media.length) rebaseTaskUploads(db, publicApiUrl);
      db.run("INSERT OR REPLACE INTO config (key,value) VALUES ('database_instance_id',?)", [crypto.randomUUID()]);
      await initMaildir(join(temp, "mail"));
      return { runtime, records };
    } finally {
      db.close();
    }
  });
}
