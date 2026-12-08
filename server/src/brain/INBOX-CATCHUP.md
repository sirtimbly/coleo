# Inbox catch-up

The production route uses `planCatalogueCatchup`. Analysis is read-only; Apply
requires explicit archive/retain dispositions and revalidates source and fact
fingerprints before moving mail.

## Bounded calls, unlimited mailbox count

Defaults live in `inbox-catchup-batching.ts`:

| Setting | Default | Meaning |
| --- | --- | --- |
| `COLEO_INBOX_CATCHUP_BATCH_MESSAGES` | 64 | Maximum message parts per discovery call (1–256) |
| `COLEO_INBOX_CATCHUP_CONCURRENCY` | 4 | Maximum simultaneous jobs in discovery, reconciliation, message evaluation or summary generation (1–8) |
| Input payload | 100,000 UTF-8 bytes | Discovery, thread comparison and summary batches; prompts have additional headroom |
| Message part | 12,000 serialized UTF-8 bytes | Long bodies are split without removing any text |
| Thread comparison page | 24 candidates | Bounded cross-batch duplicate reconciliation |

Discovery receives every message part and batch-relevant authoritative facts.
Identical cross-batch proposals collapse in code; semantic duplicate proposals
are compared in bounded pages. All distinct criteria variants remain available
to JEV, while final operator actions use their canonical thread identity.
There is no global message or thread count cap. Many genuinely distinct thread
candidates increase pairwise reconciliation work.

JEV question packets are bounded separately. Large catalogues are routed first,
then checked for uncovered issues against relevant scopes. A message evaluated
in several parts always remains unarchived: partial context cannot authorize
full-message closure. Oversized metadata is retained for manual review.
Large action summaries use bounded evidence notes over every original part,
then reduce those notes as needed. Evidence batches share the configured request
limit across actions and are assembled in source order. Progress counts completed
evidence batches and actions. An invalid note or draft gets one targeted retry.
If validation fails again, the review identifies the affected action and keeps
its unread originals in the inbox on Apply.

Subjects containing `infrastructure health issues detected` (case insensitive)
use the stable `coleo:infrastructure-health` thread in the mail projection.
Catch-up excludes those messages from both models, combines them into one
health-review action, and offers surplus notices for archive on Apply. This
grouping does not assert that a historical failure is still occurring or fixed.

Progress reports discovery and reconciliation batch counts. Private job
diagnostics record actual model calls and discovery batches. Tests use isolated
mailboxes; analysis alone never changes live mail.
# Operator batch settings

Settings → Catch me up controls discovery payload bytes (100,000–4,000,000)
and message parts per batch (1–4,096). Both limits apply; defaults remain
100,000 bytes and 64 parts. Saved preferences live in the runtime's
`inbox-catchup-settings.json` and apply to subsequent reviews without restart.
They override `COLEO_INBOX_CATCHUP_INPUT_BYTES` and
`COLEO_INBOX_CATCHUP_BATCH_MESSAGES` environment defaults.
Bytes measure serialized UTF-8 evidence, not model tokens. Leave context space
for instructions and up to 16,384 output tokens. These controls affect discovery,
not JEV's per-question budget or archival confidence requirements.

## Live action threads

The Inbox now opens on **Action threads**, with **Raw messages** as a reversible
display toggle. This derived view does not write summary mail, mark originals
read, or archive them. The older review/Apply flow remains available from raw mail.

Brain polls and inbox reads do not run model analysis. The web client polls the saved snapshot and live
blockers. **Analyze mail with AI** starts one paid analysis. Concurrent requests share the active run.
A failure requires a new operator request. A first run can analyze the full mailbox, including archived mail.
Index writers share a cross-process lock. Manual review and Apply have a separate
mailbox lock, so either can proceed while the index is being prepared.
This is eventually updated, not a transactional live stream: the UI retains the previous snapshot while updating or failing.

`inbox-action-threads/index.json` stores stable catalogue identities, canonical
thread mappings, message/fact fingerprints, validated model answers and summaries.
Full original bodies remain in maildir. A complete successful pass atomically
replaces the index; interrupted/failed passes cannot replace valid results.

Discovery runs only on new/changed evidence or relevant facts. New proposals are
reconciled with existing threads; equivalent proposals use the existing criteria
and identity. Per-message/per-question caching reuses unchanged judgments, and
summary caching reuses unchanged evidence. New independent criteria may require
checking older evidence for previously unseen relationships; uncertainty remains
visible rather than silently excluding mail. No-change checks make no model calls.
Model changes invalidate interpretation caches; policy/schema changes must bump
the index VERSION in `inbox-action-index.ts`. Observation timestamps alone do not
invalidate results. Decision-record changes conservatively invalidate affected
context. Reading/archiving mail changes visibility without forgetting its evidence.

The initial index includes original inbox, sent and archived mail, including read
messages, so replies can close earlier requests. Generated catch-up summaries are
excluded to avoid a feedback loop. Thread reduction always uses original message
chronology, including explicit closure and reopening. Archived-only threads appear
in history; ambiguous/uncovered inbox messages remain accessible under originals
needing review. Source previews are read-only and resolve current mailbox locations.

## Decision inbox

The web inbox loads current planning gates, pending task approvals, and human-blocked
tasks directly from SQLite while mail analysis runs. Current blockers lead the
queue. Priority, recorded downstream dependencies and waiting time order those
items. Confirmed mail decisions follow, then conflicting evidence. Mail about
Coleo runtime defects and infrastructure health appears under Coleo runtime reports. Each item
expands to its response, context and original messages. Before classification finishes, task rows can load their
mail conversation on demand from inbox, archive or sent. Long blocker notes surface an explicitly labeled
owner decision above the response controls and keep the full investigation available underneath. Ordinary uncertainty
about archival confidence is separate from a request for clarification.

Matching uses exact entity references, same-batch and cross-batch comparisons,
and cluster-level identity checks. A bounded lexical shortlist helps evaluate large
live decision catalogues. Short replies with insufficient signal retain broad
coverage. Human responses to blockers become task comments and current task facts.
A shared decision can resume operator-selected tasks. Each transition checks its
own task revision and records the response atomically. Pending work approvals go
through the Brain's existing approval/finalization flow.

New manual reviews use archive policy 3. Apply retains at least one unread original
per open decision and creates zero summary emails. Existing policy-2 reviews
honor the delivery and archive choices already shown to the operator. Both analysis
paths exclude generated catch-up mail from evidence.

## Use a local Codex subscription

Under **Brain → Overview & models → Configuration → Edit**, set **Brain model provider**
to **Local Codex CLI (ChatGPT subscription)**. Prepare plan, plan readiness checks,
task preparation, inbox analysis, and background Brain reasoning use this setting.
Run `codex login status` as the OS user running the API and Brain. Both processes
need `codex` on PATH. Each request runs in a temporary directory with a read-only
sandbox. Set `COLEO_BRAIN_CODEX_MODEL` to override the CLI's default model.

For a server override, set `COLEO_BRAIN_MODEL_PROVIDER=codex-cli` in the API and
Brain environments. The default value, `api`, uses the metered Brain model.
The saved project preference is `[brain].model_provider` in config.toml.
Existing `inbox_model_provider`, `COLEO_INBOX_MODEL_PROVIDER`, and
`COLEO_INBOX_CODEX_MODEL` settings apply to the same Brain operations.
Codex login and usage-limit failures stay on the selected provider.
Arm execution, embeddings, and JEV evaluation use their own provider settings.
