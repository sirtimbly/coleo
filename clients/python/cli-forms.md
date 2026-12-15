# Interactive CLI forms

`coleo-client arms spawn` and `coleo-client harnesses create` guide terminal users through
setup. Use `--interactive --name ada` to prefill a field or `--no-input` to skip prompts.
Flag-driven invocations, redirected input/output and `--json` stay noninteractive by default.
Explicit `--interactive` needs a terminal and human-readable output.

When prompted, choose a provider and model to browse the selected arm host's live
catalog. Enter a number to select, type part of a name or ID to filter, or use `>`
and `<` to page through results. `/` clears the filter. Decline the picker to keep
the existing profile, template or server defaults. With `--interactive --provider ID`
you go straight to that provider's models.

## Architecture

1. **API contract.** `server/src/api/arm-requests.ts` defines Zod request shapes used for
   the route body types. The CLI combines the create profile with selected spawn inputs.
   Run `bun server/src/api/arm-requests.ts` to refresh the packaged JSON Schema. The
   `arm-requests.test.ts` drift check compares it with the generator. This is a release-time
   contract; runtime validation and default resolution remain the server's responsibility.
2. **Form template.** `spawn_form.py` orders the fields and maps wire keys to labels and
   flags. It supplies live choices from the selected API. An arm template is a server-side
   preset, distinct from this presentation template. Display inherited values as hints;
   omit them from submissions so server defaults and existing profiles remain authoritative.
3. **Renderer.** `cli_forms.py` uses Rich for text, numbered choices and confirmation.
   It handles the flat string inputs used here, including required fields, minimum length
   and enum flags. Keep command-specific decisions such as host compatibility outside it.
4. **Submission.** `arms_cli.py` owns the create/spawn sequence, recovery, partial failure
   and watching for both entry paths. No writes occur during prompting.

## Proposed next forms

Start with `harnesses edit ID`: fetch the profile, show current values, track explicit
changes, and PATCH only changed fields. Treat blank as keep; offer clear only on nullable
fields. Then add `hosts create/edit` with one shared template and a roles multiselect.
Move required-flag checks after input collection for create; reject missing fields in
batch mode before writing.

If forms grow beyond flat inputs, use Python `jsonschema` for full validation and
`questionary` for searchable or multiselect choices. Keep discovery and submission in
named adapters. A future Textual renderer can share field metadata and validation while
retaining card-action version checks for tasks and bugs.
