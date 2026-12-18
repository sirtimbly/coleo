import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getColeoDir } from "../../config";
import { HttpError } from "../middleware/error";

let exporting = false;

export async function hostedBackup(request: Request, database: string): Promise<Response> {
  if (!process.env.COLEO_TENANT_SLUG || request.headers.get("x-reef-export") !== "1") {
    throw new HttpError(404, "Hosted export unavailable");
  }
  if (exporting) throw new HttpError(409, "A backup is already in progress");
  exporting = true;
  let stage: string | undefined;
  try {
    stage = await mkdtemp(join(tmpdir(), "coleo-export-"));
    const child = Bun.spawn(["bun", "--no-env-file", join(import.meta.dir, "../../cli/hosted-backup.ts"),
      getColeoDir(), database, stage], {
      env: { PATH: process.env.PATH, HOME: stage },
      stdout: "ignore", stderr: "ignore",
    });
    const timer = setTimeout(() => child.kill(), 120_000);
    try {
      if (await child.exited !== 0) throw new HttpError(503, "Could not create a portable backup");
    } finally {
      clearTimeout(timer);
    }
    const checksum = await readFile(join(stage, "checksum"), "utf8");
    // Keep the descriptor alive while the private staging directory is removed.
    const handle = await open(join(stage, "archive"), "r");
    const { size } = await handle.stat();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const buffer = new Uint8Array(256 * 1024);
          const { bytesRead } = await handle.read(buffer);
          if (bytesRead) controller.enqueue(buffer.subarray(0, bytesRead));
          else {
            await handle.close();
            controller.close();
          }
        } catch (error) {
          await handle.close();
          controller.error(error);
        }
      },
      cancel: () => handle.close(),
    });
    return new Response(stream, {
      headers: {
        "content-type": "application/octet-stream", "content-length": String(size),
        "x-reef-sha256": checksum, "cache-control": "no-store",
      },
    });
  } finally {
    exporting = false;
    if (stage) await rm(stage, { recursive: true, force: true });
  }
}
