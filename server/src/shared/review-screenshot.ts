export const SCREENSHOT_DIRECTORY = ".coleo/run/screenshots";

export const SCREENSHOT_INSTRUCTIONS =
  "For a visible bug or UI change, capture the relevant state when possible. Prefer the original failure for a bug. " +
  `Crop out secrets and personal data. Create ${SCREENSHOT_DIRECTORY} under the project root and save a uniquely ` +
  "named PNG there (up to 10 MiB). To upload it to the Inbox, pass its project-relative path as screenshot_path " +
  `(for example, "${SCREENSHOT_DIRECTORY}/export-01.png"). ` +
  "Do not commit the image. Explain what you observed in plain language even if a screenshot is unavailable.";
