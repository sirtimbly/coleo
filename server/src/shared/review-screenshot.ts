export const SCREENSHOT_DIRECTORY = ".coleo/run/screenshots";
export const SCREENSHOT_INSTRUCTIONS = `For UI work, capture the original failure or visible change when possible.
Crop out secrets and personal data. Create ${SCREENSHOT_DIRECTORY}/ under the project root. Save a unique PNG
(up to 10 MiB) and pass its relative path as screenshot_path (e.g. "${SCREENSHOT_DIRECTORY}/export-01.png")
for the Inbox. Do not commit it. Explain what you observed in plain language even without an image.`;
