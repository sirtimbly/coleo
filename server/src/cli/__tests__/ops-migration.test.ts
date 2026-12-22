import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ZipFile } from "yazl";
import { initDatabase, openDatabase } from "../../db";
import { assertFreshControl, restoreMigration } from "../ops-migration";
import { unpackBundle } from "../reef-archive";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "ops-migrate-"));
  roots.push(root);
  const dir = join(root, ".coleo");
  const bundle = join(root, "bundle");
  const target = join(root, "target");
  const db = await initDatabase(join(dir, "coleo.db"));
  const run = async (...args: string[]) => {
    const proc = Bun.spawn(
      [process.execPath, join(import.meta.dir, "../ops.ts"), "--json", "--dir", dir, "migrate", ...args],
      { cwd: root, env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
    );
    const result = JSON.parse(await new Response(proc.stdout).text());
    expect(await proc.exited).toBe(result.ok ? 0 : 1);
    return result;
  };
  return { dir, bundle, target, db, run };
}

test("migration includes committed WAL data, relocates uploads and leaves local credentials and arms alone", async () => {
  const { dir, bundle, target, db, run } = await fixture();
  try {
    assertFreshControl(dir);
    await mkdir(join(dir, "uploads"));
    await writeFile(join(dir, "uploads", "image.png"), "image");
    await writeFile(join(dir, ".env"), "COLEO_API_KEY=private-token");
    db.exec(`INSERT INTO config(key,value) VALUES ('imap_password','private-token');
      INSERT INTO tasks(id,subject,description) VALUES ('t','test','test');
      INSERT INTO arms(id,name,domain,harness,status,pid,workdir) VALUES ('a','test','dev','test','running',99,'/local');
      INSERT INTO uploaded_media(id,kind,filename,mime_type,size_bytes,storage_path,access_token)
        VALUES ('x','image','image.png','image/png',5,'/local/uploads/image.png','a+b/c=');`);
    const context = {
      notes: "keep",
      attachments: [
        { uploadId: "external", contentUrl: "https://cdn.example/image" },
        { uploadId: "x", filename: "image.png", contentUrl: "http://localhost:8080/uploads/x/content?token=old" },
      ],
    };
    db.run("UPDATE tasks SET context=? WHERE id='t'", [JSON.stringify(context)]);
    expect(() => assertFreshControl(dir)).toThrow("fresh");
    expect((await run("plan")).records.tasks).toBe(1);
    const result = await run("export", bundle);
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private-token");
    expect((await readdir(bundle)).sort()).toEqual(["coleo.db", "manifest.json", "uploads"]);
    const resultRestore = await run("restore", bundle, "--dir", target, "--public-api-url", "https://new.example/coleo/");
    expect(resultRestore.records.tasks).toBe(1);
    const restored = openDatabase(join(target, "coleo.db"), { readonly: true });
    try {
      expect(restored.query("SELECT status,pid,workdir FROM arms").get()).toEqual({
        status: "stopped",
        pid: null,
        workdir: null,
      });
      expect(restored.query("SELECT value FROM config WHERE key='imap_password'").get()).toBeNull();
      expect(restored.query("SELECT storage_path FROM uploaded_media").get()).toEqual({
        storage_path: join(target, "uploads/image.png"),
      });
      const row = restored.query("SELECT context FROM tasks WHERE id='t'").get() as { context: string };
      expect(JSON.parse(row.context)).toEqual({
        ...context,
        attachments: [
          context.attachments[0],
          { ...context.attachments[1], contentUrl: "https://new.example/coleo/uploads/x/content?token=a%2Bb%2Fc%3D" },
        ],
      });
      expect(db.query("SELECT context FROM tasks WHERE id='t'").get()).toEqual({ context: JSON.stringify(context) });
      expect(db.query("SELECT pid FROM arms").get()).toEqual({ pid: 99 });
      expect(db.query("SELECT value FROM config WHERE key='imap_password'").get()).toEqual({ value: "private-token" });
    } finally {
      restored.close();
    }
    await expect(restoreMigration(bundle, target)).rejects.toThrow("nonexistent");
  } finally {
    db.close();
  }
});

test("corrupt files and symlinks cannot publish a partial migration", async () => {
  const { dir, bundle, target, db, run } = await fixture();
  db.close();
  await mkdir(join(dir, "templates"));
  await writeFile(join(dir, "templates", "prompt"), "original");
  expect((await run("export", bundle)).ok).toBe(true);
  await writeFile(join(bundle, "templates", "prompt"), "edited");
  await expect(restoreMigration(bundle, target)).rejects.toThrow("checksum");
  await expect(readdir(target)).rejects.toThrow();
  await symlink(join(dir, "coleo.db"), join(dir, "templates", "link"));
  expect((await run("export", target)).error).toContain("symlink");
  expect(await readFile(join(dir, "templates", "prompt"), "utf8")).toBe("original");
});

test("ZIP exports restore from the CLI without overwriting existing files", async () => {
  const { dir, bundle, target, db, run } = await fixture();
  db.exec("INSERT INTO tasks(id,subject,description) VALUES ('a','from zip','test')");
  db.close();
  await mkdir(join(dir, "uploads"));
  const bytes = crypto.getRandomValues(new Uint8Array(65536));
  await writeFile(join(dir, "uploads", "photo.jpg"), Buffer.concat(Array(9).fill(bytes)));
  const archive = bundle + ".zip";
  const result = await run("export", archive);
  expect(result).toMatchObject({ ok: true, bundle: archive, records: { tasks: 1 } });
  expect((await stat(archive)).mode & 0o777).toBe(0o600);
  const original = await readFile(archive);
  expect(original.readUInt32LE()).toBe(0x04034b50);
  expect((await run("export", archive)).ok).toBe(false);
  expect(await readFile(archive)).toEqual(original);
  expect((await run("restore", archive, "--dir", target)).records.tasks).toBe(1);
  expect(await readFile(join(target, "uploads", "photo.jpg"))).toEqual(await readFile(join(dir, "uploads", "photo.jpg")));
  await writeFile(archive, original.subarray(0, -10));
  expect((await run("restore", archive, "--dir", target + "-bad")).ok).toBe(false);
  expect(await Bun.file(join(target + "-bad", "coleo.db")).exists()).toBe(false);
});

test("ZIP extraction rejects links, unexpected roots and duplicate files", async () => {
  const { db, bundle, target } = await fixture();
  db.close();
  for (const [i, name] of ["uploads/link", "private/key", "coleo.db"].entries()) {
    const zip = new ZipFile();
    zip.addBuffer(Buffer.from("data"), name, { mode: i === 0 ? 0o120777 : 0o100600 });
    if (i === 2) zip.addBuffer(Buffer.from("duplicate"), name);
    zip.end();
    const chunks: Buffer[] = [];
    for await (const chunk of zip.outputStream) chunks.push(Buffer.from(chunk));
    await writeFile(bundle, Buffer.concat(chunks));
    await expect(unpackBundle(bundle, target + i)).rejects.toThrow();
  }
});
