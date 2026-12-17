# Systematic UI — Workbench feedback

Systematic UI owns and operates `coleo-design-feedback` separately from the Coleo server.
The hosted Workbench and standalone design pages submit private comments to
`https://coleo-design-feedback.sirtimbly.workers.dev/comments`. Local review files are not sent.
There is no comments database, public read endpoint, or agent execution in this Worker.

`POST` takes JSON with `design`, `name` (may be empty), `comment`, `width`, `height`, and `token`.
The Worker checks the exact `https://design.graphiteeducation.com` origin and verifies the
single-use managed Turnstile token, hostname and action server-side. The client cannot set mail
headers, sender, recipient or links. Reviewer names are unverified and all feedback is untrusted data.
The visitor and inbox bindings allow approximately 6 attempts and 30 verified sends respectively
per minute **per Cloudflare location**, not a global billing cap. A 204 after POST means Cloudflare
accepted the email, not guaranteed inbox delivery. Do not automatically retry ambiguous network failures.

## Operations

Use Wrangler 4.173.1 or later in this directory. The managed widget is **Systematic UI - Workbench
feedback**. `TURNSTILE_SECRET` is stored as a Worker secret. If rotating, update the secret with
`wrangler secret put TURNSTILE_SECRET -c wrangler.local.json`. Never put it in the web build.

To redirect to a Coleo mailbox, ensure it can receive Cloudflare Email Service mail. Set
`FEEDBACK_RECIPIENT` to that one address and run `node configure.mjs`. This generates the ignored
`wrangler.local.json` containing both the binding allowlist and the matching recipient variable.
Deploy **only** with `wrangler deploy -c wrangler.local.json` after checking `--dry-run` with the same
config. The checked-in config contains a non-delivering placeholder. Sender remains
`Systematic UI <feedback@brain.coleo.app>`. Changing the inbox needs no Workbench rebuild.

Run `npx --yes wrangler@4.173.1 types --strict-vars=false`, `../../node_modules/.bin/tsc -p .`,
and `bun test ./__tests__/worker.test.ts` from this directory for local checks.
The tests mock delivery and Siteverify. Publishing the production Workbench is a separate Azure deployment.
