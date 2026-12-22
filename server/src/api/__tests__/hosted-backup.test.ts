import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unpackBundle } from "../../cli/reef-archive";
import { initDatabase, openDatabase } from "../../db";
import { hostedBackup } from "../routes/hosted-backup";

test("hosted export produces a verified portable archive and omits configured credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "coleo-archive-test-"));
  const previous = { dir: process.env.COLEO_DIR, slug: process.env.COLEO_TENANT_SLUG };
  const database = join(root, ".coleo", "coleo.db");
  const db = await initDatabase(database);
  try {
    process.env.COLEO_DIR = join(root, ".coleo");
    process.env.COLEO_TENANT_SLUG = "demo";
    db.exec("INSERT INTO config(key,value) VALUES ('test_api_key','example-secret')");
    db.exec("INSERT INTO tasks(id,subject,description) VALUES ('t','test','test')");
    await expect(hostedBackup(new Request("https://example.org"), database)).rejects.toThrow();
    const response = await hostedBackup(new Request("https://example.org", {
      method: "POST", headers: { "x-reef-export": "1" },
    }), database);
    expect(response.headers.get("content-type")).toBe("application/zip");
    const archive = join(root, "backup");
    await writeFile(archive, new Uint8Array(await response.arrayBuffer()));
    expect((await readFile(archive)).readUInt32LE()).toBe(0x04034b50);
    const bundle = join(root, "bundle");
    await unpackBundle(archive, bundle, response.headers.get("x-reef-sha256") ?? "");
    const snapshot = await openDatabase(join(bundle, "coleo.db"));
    try {
      expect(snapshot.query("SELECT id FROM tasks WHERE id='t'").get()).toEqual({ id: "t" });
      expect(snapshot.query("SELECT key FROM config WHERE key='test_api_key'").get()).toBeNull();
    } finally { snapshot.close(); }
  } finally {
    db.close();
    if (previous.dir === undefined) delete process.env.COLEO_DIR;
    else process.env.COLEO_DIR = previous.dir;
    if (previous.slug === undefined) delete process.env.COLEO_TENANT_SLUG;
    else process.env.COLEO_TENANT_SLUG = previous.slug;
    await rm(root, { recursive: true, force: true });
  }
});
