import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";
import { SCREENSHOT_DIRECTORY } from "../../shared/review-screenshot";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_BYTES = 10 * 1024 * 1024;

interface ScreenshotUpload {
  projectRoot: string;
  apiUrl: string;
  apiKey: string;
}

// The arm host owns the file. Never ask the Brain or API host to open an arm-provided path.
async function readScreenshot(projectRoot: string, name: string): Promise<File> {
  const directory = join(await realpath(projectRoot), SCREENSHOT_DIRECTORY);
  if (await realpath(directory) !== directory) throw new Error("Use a local screenshot directory without symlinks.");
  const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > MAX_BYTES) {
      throw new Error("Use a regular PNG file up to 10 MiB.");
    }
    const bytes = await file.readFile();
    if (bytes.length !== info.size || !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
      throw new Error("Finish saving the screenshot as a PNG before sending it.");
    }
    return new File([bytes], name, { type: "image/png" });
  } finally {
    await file.close();
  }
}

export async function uploadReviewScreenshot(path: string, target: ScreenshotUpload): Promise<string> {
  const name = path.slice(SCREENSHOT_DIRECTORY.length + 1);
  if (!path.startsWith(SCREENSHOT_DIRECTORY + "/") || !/^[\w-][\w.-]*\.png$/i.test(name)) {
    throw new Error(`Save a PNG in ${SCREENSHOT_DIRECTORY}/ and pass its relative path, e.g. ${SCREENSHOT_DIRECTORY}/repro.png.`);
  }

  const form = new FormData();
  form.set("file", await readScreenshot(target.projectRoot, name));
  const response = await fetch(`${target.apiUrl}/api/uploads/images`, {
    method: "POST",
    headers: { "X-API-Key": target.apiKey },
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Screenshot upload failed (HTTP ${response.status}). Retry or omit screenshot_path.`);
  const { attachment } = await response.json() as { attachment: { contentUrl: string } };
  // Arm Host, API and browser origins can all differ. Preserve only the signed content path.
  const url = new URL(attachment.contentUrl);
  if (!/^\/uploads\/[\w-]+\/content$/.test(url.pathname) || !url.searchParams.get("token")) {
    throw new Error("Coleo did not return a usable screenshot link.");
  }
  return url.pathname + url.search;
}
