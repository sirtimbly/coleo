import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { Hono } from "hono";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";

import { getUploadedMedia } from "../../db/state";
import { uploadReviewScreenshot } from "../../mcp/tools/review-screenshot";
import { SCREENSHOT_DIRECTORY } from "../../shared/review-screenshot";
import { createUploadApiRoutes, createUploadContentRoutes } from "../routes/uploads";
import type { TaskAttachment } from "../../types";

function createTestDb(): Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE uploaded_media (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      access_token TEXT NOT NULL UNIQUE,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

describe("uploads API", () => {
  let db: Database;
  let app: Hono<{ Variables: { db: Database } }>;
  let tempDir: string;
  let originalColeoDir: string | undefined;

  beforeEach(async () => {
    db = createTestDb();
    tempDir = await mkdtemp(join(tmpdir(), "coleo-uploads-test-"));
    originalColeoDir = process.env.COLEO_DIR;
    process.env.COLEO_DIR = tempDir;

    app = new Hono<{ Variables: { db: Database } }>();
    app.use("*", async (c, next) => {
      c.set("db", db);
      return next();
    });
    app.route("/api/uploads", createUploadApiRoutes());
    app.route("/uploads", createUploadContentRoutes());
  });

  afterEach(async () => {
    db.close();
    if (originalColeoDir === undefined) {
      delete process.env.COLEO_DIR;
    } else {
      process.env.COLEO_DIR = originalColeoDir;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it("stores an arm screenshot and serves its signed link after the local copy is gone", async () => {
    const path = SCREENSHOT_DIRECTORY + "/screen.png";
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    await mkdir(join(tempDir, SCREENSHOT_DIRECTORY), { recursive: true });
    await writeFile(join(tempDir, path), image);
    let uploaded: Response;
    await using server = Bun.serve({
      hostname: "127.0.0.1", port: 0,
      async fetch(req) {
        if (req.headers.get("X-API-Key") !== "test-key") return new Response(null, { status: 401 });
        const response = await app.fetch(req);
        uploaded = response.clone();
        return response;
      },
    });
    const target = { apiUrl: server.url.origin, apiKey: "test-key", projectRoot: tempDir };
    await expect(uploadReviewScreenshot(path, { ...target, apiKey: "wrong" })).rejects.toThrow("HTTP 401");
    const link = await uploadReviewScreenshot(path, target);
    await rm(join(tempDir, path));
    expect(uploaded!.status).toBe(201);
    const { attachment } = await uploaded!.json() as { attachment: TaskAttachment };
    expect(attachment).toMatchObject({ filename: "screen.png", mimeType: "image/png" });
    expect(link).toMatch(/^\/uploads\/upload-[\w-]+\/content\?token=/);
    expect(attachment.contentUrl).toEndWith(link);
    const stored = getUploadedMedia(db, attachment.uploadId);
    expect(stored?.sizeBytes).toBe(image.length);
    expect(await readFile(stored!.storagePath)).toEqual(image);
    const response = await app.request("http://browser.test" + link);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(image);
  });

  it("does not upload unrelated files, symlinks or non-PNG content", async () => {
    const target = { apiUrl: "http://127.0.0.1:1", apiKey: "test-key", projectRoot: tempDir };
    const dir = join(tempDir, SCREENSHOT_DIRECTORY);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "text.png"), "plain text");
    await symlink(join(dir, "text.png"), join(dir, "link.png"));
    await expect(uploadReviewScreenshot(SCREENSHOT_DIRECTORY + "/../other.png", target)).rejects.toThrow("relative path");
    await expect(uploadReviewScreenshot(SCREENSHOT_DIRECTORY + "/text.png", target)).rejects.toThrow("as a PNG");
    await expect(uploadReviewScreenshot(SCREENSHOT_DIRECTORY + "/link.png", target)).rejects.toThrow();
  });
});
