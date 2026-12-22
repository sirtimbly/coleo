import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { SCREENSHOT_DIRECTORY } from "../../shared/review-screenshot";
import type { TaskAttachment } from "../../types";

interface ScreenshotUpload {
  projectRoot: string;
  apiUrl: string;
  apiKey: string;
}

// Read only a bounded, regular PNG on the arm host. The Brain never opens a supplied path.
async function readScreenshot(root: string, path: string): Promise<File> {
  const name = basename(path);
  if (path !== `${SCREENSHOT_DIRECTORY}/${name}` || !/^[\w-][\w.-]*\.png$/i.test(name)) {
    throw new Error(`Use a project-relative path such as ${SCREENSHOT_DIRECTORY}/repro.png.`);
  }
  const dir = join(await realpath(root), SCREENSHOT_DIRECTORY);
  if (await realpath(dir) !== dir) throw new Error("Use a local screenshot directory without symlinks.");
  await using file = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const stat = await file.stat();
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 10 * 1024 * 1024) throw new Error("Use a PNG up to 10 MiB.");
  const bytes = Buffer.alloc(stat.size);
  if ((await file.read(bytes)).bytesRead !== stat.size || bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a") {
    throw new Error("Finish saving the screenshot as a PNG before sending it.");
  }
  return new File([bytes], name, { type: "image/png" });
}

export async function uploadReviewScreenshot(path: string, target: ScreenshotUpload): Promise<string> {
  const body = new FormData();
  body.set("file", await readScreenshot(target.projectRoot, path));
  const response = await fetch(`${target.apiUrl}/api/uploads/images`, {
    method: "POST", body, headers: { "X-API-Key": target.apiKey }, redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Screenshot upload failed (HTTP ${response.status}). Retry or omit screenshot_path.`);
  const { attachment } = await response.json() as { attachment: TaskAttachment };
  const url = new URL(attachment.contentUrl);
  if (!/^\/uploads\/[\w-]+\/content$/.test(url.pathname) || !url.searchParams.get("token")) {
    throw new Error("Coleo did not return a usable screenshot link.");
  }
  return url.pathname + url.search;
}
