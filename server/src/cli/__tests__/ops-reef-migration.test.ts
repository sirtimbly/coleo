import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database, initDatabase, openDatabase } from "../../db";
import { getMigrations } from "../../db/migration-catalog";
import { migrateDatabase } from "../../db/migration-runner";
import { digest } from "../ops-migration";
import { packBundle, unpackBundle } from "../reef-archive";

// Exercise the same object keys and publication order on both sides of the split runtime.
const fakeAws = `#!/usr/bin/env bun
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const args = process.argv.slice(2);
if (args[0] === "--endpoint-url") args.splice(0, 4);
const [, action, from, to] = args;
const option = name => args[args.indexOf(name) + 1];
const bucket = process.env.BUCKET + "/";
const local = path => path.replace("s3://tenant/", bucket);
if (action === "list-objects-v2") {
  const prefix = option("--prefix");
  const keys = existsSync(bucket + prefix) ? readdirSync(bucket + prefix).map(k => prefix + k) : [];
  console.log(option("--query") === "KeyCount" ? keys.length : keys.join("\\t"));
} else if (action === "put-object") {
  const dest = bucket + option("--key");
  mkdirSync(dirname(dest), {recursive:true});
  writeFileSync(dest, readFileSync(option("--body")), {flag:"wx"});
} else if (action === "head-object" || action === "ls") {
  if (!existsSync(action === "ls" ? local(from) : bucket + option("--key"))) process.exit(1);
} else if (action === "cp" || action === "sync") {
  if (from === "-") writeFileSync(local(to), readFileSync(0));
  else if (to === "-") process.stdout.write(readFileSync(local(from)));
  else cpSync(local(from), local(to), {recursive:true});
} else process.exit(2);
`;

test("Reef binds uploads to the slug, activates once and keeps control and agent state isolated", async () => {
  const root = await mkdtemp(join(tmpdir(), "reef-test-"));
  try {
    const bucket = join(root, "r2");
    const source = join(root, "source");
    const bundle = join(root, "bundle");
    const runtime = join(root, "runtime");
    const db = await initDatabase(join(source, "coleo.db"));
    await mkdir(join(source, "uploads"));
    await writeFile(join(source, "uploads", "demo.png"), "image");
    db.exec(`INSERT INTO tasks(id,subject,description,context)
      VALUES ('t','test','test','{"attachments":[{"uploadId":"demo","contentUrl":"http://localhost:8080/old"}]}');
      INSERT INTO uploaded_media(id,kind,filename,mime_type,size_bytes,storage_path,access_token)
      VALUES ('demo','image','demo.png','image/png',5,'/local/uploads/demo.png','abc');`);
    db.close();
    const existing = await initDatabase(join(bucket, "control/coleo.db"));
    existing.exec("INSERT INTO tasks(id,subject,description) VALUES ('old','remote progress','test')");
    existing.close();
    await writeFile(join(bucket, "control/.migration-v1"), "demo");
    await writeFile(join(root, "aws"), fakeAws, { mode: 0o755 });
    const env = {
      PATH: `${root}:${process.env.PATH}`,
      BUCKET: bucket,
      COLEO_TENANT_SLUG: "demo",
      COLEO_DIR: runtime,
      COLEO_R2_BUCKET: "tenant",
      AWS_ENDPOINT_URL: "https://test.r2.cloudflarestorage.com",
    };
    const run = async (...args: string[]) => {
      const proc = Bun.spawn(args, { env, stdout: "pipe", stderr: "pipe" });
      return {
        code: await proc.exited,
        out: await new Response(proc.stdout).text(),
        err: await new Response(proc.stderr).text(),
      };
    };
    const ops = (...args: string[]) =>
      run(process.execPath, "server/src/cli/ops.ts", "--dir", source, "migrate", ...args);
    expect((await ops("export", bundle)).code).toBe(0);
    const upload = (slug: string, ...options: string[]) =>
      ops("reef", bundle, "--bucket", "tenant", "--slug", slug, ...options);
    expect((await upload("wrong", "--fresh-only")).err).toContain("slug");
    expect((await upload("demo")).err).toContain("replace all existing Coleo progress in demo.coleo.app");
    expect((await upload("demo", "--confirm-overwrite", "other")).err).toContain("Nothing was uploaded");
    expect(await Bun.file(join(bucket, "migration/flags/request")).exists()).toBe(false);
    expect((await upload("demo", "--fresh-only")).code).toBe(0);
    expect((await upload("demo", "--fresh-only")).err).toContain("pending");
    const entrypoint = await readFile("docker/cloudflare-control-entrypoint.sh", "utf8");
    // Run just startup storage handling, before any external services launch.
    const boot = () =>
      run(
        "bash",
        "-c",
        `set -euo pipefail\n${entrypoint.slice(
          entrypoint.indexOf("COLEO_DIR="),
          entrypoint.indexOf('rm -f "$COLEO_DIR/run/indexer.pid"'),
        )}`,
      );
    expect((await boot()).err).toContain("fresh Reef workspace");
    expect(await Bun.file(join(bucket, "migration/flags/active")).exists()).toBe(false);
    await rm(join(bucket, "migration/flags/request"));
    await rm(runtime, { recursive: true });
    expect((await upload("demo", "--confirm-overwrite", "demo")).code).toBe(0);
    const first = await boot();
    expect(first.code, first.err).toBe(0);
    expect(await readFile(join(bucket, "migration/flags/active"), "utf8")).toStartWith("demo/");
    const migrated = openDatabase(join(bucket, "control-migrated/coleo.db"));
    expect(migrated.query("SELECT json_extract(context,'$.attachments[0].contentUrl') AS url FROM tasks").get())
      .toEqual({ url: "https://demo.coleo.app/uploads/demo/content?token=abc" });
    migrated.run("UPDATE tasks SET subject='updated'");
    migrated.close();
    await rm(runtime, { recursive: true });
    await mkdir(runtime);
    const second = await boot();
    expect(second.code, second.err).toBe(0);
    const restored = openDatabase(join(runtime, "coleo.db"));
    expect(restored.query("SELECT subject FROM tasks").get()).toEqual({ subject: "updated" });
    restored.close();
    const original = openDatabase(join(bucket, "control/coleo.db"));
    expect(original.query("SELECT id FROM tasks").get()).toEqual({ id: "old" });
    original.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("device login, direct signed upload and hosted restoration agree on the archive and overwrite decision", async () => {
  const root = await mkdtemp(join(tmpdir(), "reef-device-"));
  try {
    const source = join(root, "source");
    const db = await initDatabase(join(source, "coleo.db"));
    db.run("INSERT INTO tasks(id,subject,description) VALUES ('a','moved','test')");
    db.close();
    const preload = join(root, "mock.ts");
    await writeFile(
      preload,
      `
      globalThis.fetch = async (url,opts={})=>{
        const path=new URL(url).pathname;
        if(path==="/api/cli/config")return Response.json({clientId:"test"});
        if(path.endsWith("/authorize/device"))return Response.json({device_code:"secret-device",user_code:"TEST",verification_uri:"https://example.org",interval:1,expires_in:10});
        if(path.endsWith("/authenticate"))return Response.json({access_token:"secret-token",refresh_token:"secret-refresh"});
        if(opts.method==="PUT"){
          if(opts.headers.authorization || opts.headers["if-none-match"]!=="*")throw Error("unexpected headers");
          await Bun.write(process.env.HOME+"/archive",opts.body);
          return new Response(null);
        }
        if(opts.headers.authorization!=="Bearer secret-token")throw Error("missing login");
        if(path.endsWith("/me"))return Response.json({email:"user@example.org"});
        if(path.endsWith("/status"))return Response.json({state:"idle"});
        if(path.endsWith("/export") && opts.method==="POST"){
          const file = Bun.file(process.env.HOME+"/local.zip");
          const data = new Uint8Array(await file.arrayBuffer());
          const digest = new Bun.CryptoHasher("sha256").update(data).digest("hex");
          const stream = new ReadableStream({start(c){
            c.enqueue(data.slice(0, 37)); c.enqueue(data.slice(37)); c.close();
          }});
          return new Response(stream, {headers: {"content-type":"application/zip",
            "x-reef-sha256":path==="/api/cli/migrations/demo/export" ? digest : "0".repeat(64)}});
        }
        const body=JSON.parse(opts.body);
        if(body.confirmOverwrite!=="demo")throw Error("not confirmed");
        const id="12345678-1234-1234-1234-123456789abc";
        if(path.endsWith("/start"))return Response.json({id,partSize:33554432,urls:["https://test.r2.cloudflarestorage.com/bucket/migration/"+id+"/0000"]});
        if(path.endsWith("/complete")){
          await Bun.write(process.env.HOME+"/digest",body.digest);
          return Response.json({id,verified:true,state:"active"});
        }
        throw Error("unexpected request");
      };
    `,
    );
    const run = async (...args: string[]) => {
      const proc = Bun.spawn(
        [process.execPath, "--preload", preload, "server/src/cli/ops.ts", "--json", ...args],
        {
          env: { PATH: process.env.PATH, HOME: root },
          stderr: "pipe",
          stdout: "pipe",
        },
      );
      const output = await new Response(proc.stdout).text();
      const error = await new Response(proc.stderr).text();
      expect(output + error).not.toContain("secret-");
      const result = JSON.parse(output);
      expect(await proc.exited, output + error).toBe(result.ok === false ? 1 : 0);
      return result;
    };
    await run("auth", "login");
    const local = join(root, "local.zip");
    const hosted = join(root, "hosted.zip");
    await run("--dir", source, "migrate", "export", local);
    const downloaded = await run("migrate", "export", hosted, "--slug", "demo");
    expect(downloaded).toMatchObject({ slug: "demo", digest: await digest(local) });
    expect(await digest(hosted)).toBe(await digest(local));
    expect(await run("migrate", "reef", hosted, "--slug", "demo", "--confirm-overwrite", "demo"))
      .toMatchObject({ verified: true, bundle: hosted });
    const badZip = join(root, "bad.zip");
    expect((await run("migrate", "export", badZip, "--slug", "corrupted")).ok).toBe(false);
    expect(await Bun.file(badZip).exists()).toBe(false);
    await run("auth", "logout");
    const checksum = await readFile(join(root, "digest"), "utf8");
    expect(await digest(join(root, "archive"))).toBe(checksum);
    const importer = Bun.spawn(
      [process.execPath, "--no-env-file", "server/src/cli/reef-archive.ts", root, source, checksum, "overwrite"],
      {
        env: { PATH: process.env.PATH, HOME: root },
        stderr: "pipe",
      },
    );
    expect(await importer.exited, await new Response(importer.stderr).text()).toBe(0);
    const restored = openDatabase(join(root, "restored/coleo.db"));
    expect(restored.query("SELECT subject FROM tasks").get()).toEqual({ subject: "moved" });
    restored.close();
    const header = Buffer.from(JSON.stringify([["../escape", 0]]));
    const size = Buffer.alloc(4);
    size.writeUInt32BE(header.length);
    const bad = join(root, "bad");
    await writeFile(bad, Buffer.concat([size, header]));
    await expect(unpackBundle(bad, join(root, "invalid"), await digest(bad))).rejects.toThrow("path");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("hosted restore upgrades a pre-pause archive only on the staged copy", async () => {
  const root = await mkdtemp(join(tmpdir(), "reef-old-"));
  try {
    const bundle = join(root, "source");
    const path = join(bundle, "coleo.db");
    await mkdir(bundle);
    const db = new Database(path);
    migrateDatabase(db, getMigrations().filter((m) => m.name < "080"));
    db.close();
    const hash = await digest(path);
    await writeFile(join(bundle, "manifest.json"), JSON.stringify({
      schemaVersion: 1, files: { "coleo.db": hash },
      records: { tasks: 0, bugs: 0, arms: 0, notes: 0, messages: 0 },
    }));
    const info = await packBundle(bundle, join(root, "archive"));
    const proc = Bun.spawn([process.execPath, "--no-env-file", "server/src/cli/reef-archive.ts",
      root, join(root, "live"), info.digest, "overwrite"], { stderr: "pipe" });
    expect(await proc.exited, await new Response(proc.stderr).text()).toBe(0);
    expect(await digest(join(root, "bundle/coleo.db"))).toBe(hash);
    const restored = openDatabase(join(root, "restored/coleo.db"));
    expect(restored.query("SELECT * FROM workspace_paused_arms").all()).toEqual([]);
    restored.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
