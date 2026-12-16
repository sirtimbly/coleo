import { readFile, writeFile } from "node:fs/promises";

// Keep personal addresses out of the repository. Generate both restrictions
// from one setting, so a recipient change cannot leave a second address enabled.
const recipient = process.env.FEEDBACK_RECIPIENT;
if (!recipient || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(recipient)) {
  throw new Error("Set FEEDBACK_RECIPIENT to one mailbox.");
}
const config = JSON.parse(await readFile(new URL("wrangler.jsonc", import.meta.url), "utf8"));
config.vars.RECIPIENT = recipient;
config.send_email[0].allowed_destination_addresses = [recipient];
await writeFile(new URL("wrangler.local.json", import.meta.url), JSON.stringify(config, null, 2), { mode: 0o600 });
