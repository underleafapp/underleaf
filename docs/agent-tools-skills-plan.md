# Underleaf external agent tools — implementation plan and usage

## Goal and scope

Let external agents such as Codex use the open Underleaf editor efficiently while
preserving native V2 Plate content, user edits, document identity, and normal saves.
Workflows and skills belong to the external agent. Underleaf exposes document
capabilities and user controls; it has no built-in skill catalog or skill picker.
The existing Underleaf chat remains available with its original document tools.

The release includes shared native document operations, a guarded live-document
service, a feature-detected WebMCP adapter, automatic document registration,
and regression tests. Application/file workflows and the local MCP companion are
documented in [external-agent-workflows-plan.md](external-agent-workflows-plan.md)
and [agent-bridge.md](../scripts/agent-bridge.md). Remote authenticated MCP and operating other apps require
separate infrastructure and remain follow-on work.

## Implementation steps

1. Share native operation validation/application between the existing server agent
   and live-page tools. Keep templates and provider behavior in their adapters.
2. Expose bounded context/read, atomic batch edits, current-revision compilation,
   change review, and guarded undo. Require document identity, expected revision,
   and an operation ID for edits.
3. Stage and validate the complete batch before applying once through Plate history.
   Verify the native result, await the normal save barrier, and distinguish applied
   edits from successfully persisted edits.
4. Deduplicate identical retries with a bounded per-session operation cache. Reject
   operation-ID reuse with different arguments and prevent concurrent mutations.
5. Recheck identity, cancellation, locks, and revision at execution boundaries.
   Read unsaved live content and reject stale compilation results.
6. Register only in compatible top-level browsers. Deactivate the current service
   on navigation/unmount; unregister where the host supports removal and reuse
   dormant dispatchers where it does not.
7. Register read and edit tools automatically for the open document. Render no
   persistent floating panel or access checkboxes. Keep Stop in the existing
   command palette, normal editor undo, and agent-side review/guarded undo tools.
   Show a transient error only for registration or applied-but-unsaved edits.
   Load the optional service separately only when top-level WebMCP is present.
8. Review lifecycle races, duplicate execution, bounded outputs, native content
   preservation, save failures, history, accessibility, and dependency growth.
9. Run typecheck, meaningful tests, and production build in order; check architecture,
   test-tier classification, and bundle budgets. Verify actual browser behavior.

## Acceptance scenarios

- Reads reflect unsaved native content and preserve marks, nesting, IDs, and metadata.
- Wrong identity, stale revision, locks, invalid nodes, duplicate descendant IDs,
  and invalid batches are rejected without edits.
- Identical concurrent/repeated calls apply once; operation-ID misuse is refused.
- Save failure reports applied-but-unsaved state without allowing duplicate edits.
- Navigation, cancellation, or later changes cannot operate or verify another state.
- Whole-batch undo restores content and metadata while protecting newer history.
- Tools cannot access a document during navigation/unmount/loading. Hosts without
  unregister retain dormant dispatchers and automatically rebind to the next loaded
  document without registering duplicate names. Old mutation arguments cannot
  change the next document because identity and revision are still required.
- StrictMode replay, remounting, and document navigation require no toggles or reload.
- Stop is available in the existing command palette; editor undo remains available.

## Using external agents

Open a loaded draft in a compatible top-level Codex browser and ask Codex to work
on that tab. Read and edit tools are registered automatically; no setup checkboxes
or floating panel are needed. The browser discovers:

| Tool | Purpose |
| --- | --- |
| `getDocumentContext` | Current identity/revision, compact manifest, bounded metadata |
| `readDocument` | Up to 20 native nodes by ID/range, with truncation indicated |
| `applyDocumentChanges` | Validate/apply an atomic batch and verify the save barrier |
| `compileDocument` | Compile the captured revision with bounded diagnostics |
| `showChanges` | Review native content/metadata changes since the editor opened |
| `undoDocumentChanges` | Undo the latest batch while its applied revision is current |

Read before editing. Retain document ID/revision and use a unique `operationId`.
Each batch item is `{ name, args }` using `insertNodes`, `replaceNode`, `removeNodes`,
`moveNodes`, `setTitle`, `setPublishing`, or `setVariables`. Send complete native
Plate nodes and preserve stable IDs. Compile the current revision after editing
and inspect changes. Compilation verifies validity; visual layout claims require
actual rendered pages or screenshots.

Check both `applied` and `saved`. Applied edits can remain visible after saving
fails. Repeat the same operation ID and arguments to retrieve the cached result
without applying again. The cache belongs to the live editor session and is bounded;
it is not durable storage. Stop cancels pending work without erasing applied edits.

Leaving the editor revokes the current service and cancels pending work. Hosts
without a removal API keep dormant dispatchers that report no document available
until an editor is loaded again. They automatically dispatch to that current editor;
mutations still require its identity/revision. In a host that rejects registration
or fails cleanup, a transient error may ask for a reload. Normal navigation does
not require one. Browsers without WebMCP can use the local MCP companion;
Chromium ancestry alone does not add the browser API. The companion shares the
same live editor service and requires one-time configuration in the agent host.

## Verification record

The initial implementation used three GPT-6 Luna agents at maximum reasoning effort,
followed by parent review and corrections for registration races, bounded metadata,
stale results, save failure/retry behavior, delayed Plate bookkeeping, and history.
The service baseline is captured when a compatible browser opens the editor.
Unsupported browsers do not load or validate the optional document service.

The initial release passed 3,994 tests across 443 files, TypeScript checks,
architecture/test-tier guards, production build, and bundle budgets without baseline
changes. Subsequent removal of built-in skills retains external-agent service tests
and replaces skill composer tests with plain-request routing regressions.

The removal passed TypeScript checks and all 57 affected tests across eight files,
including all live-document service/browser/autosave tests. The full-suite run
passed 4,092 tests and initially failed five; one new assertion was corrected and
passed on rerun. Four failures remain in the existing default-panel and chart UI
tests (two files); no unrelated UI or user edits were changed to address them.
Test-tier classification passed for all 452 remaining test files.
The architecture guard reports existing size overruns in `document-editor-page`,
`block-draggable`, and the locally modified `block-menu`; it reports zero import
cycles. This change reduces the editor page from 806 to 802 lines. Architecture
baselines and unrelated files were not changed to silence these reports.
The final production build and bundle budgets passed. Loading the optional agent
controls separately reduced the editor's static closure from 706.4 to 690.3 KiB
gzip, below its 701.0 KiB budget. Shell and global CSS are 163.8 and 49.2 KiB.

A real Codex browser smoke verified native read/edit, save confirmation, review,
whole-batch undo, retry deduplication, protection of later edits, current-revision
Typst compilation, revoked callbacks, and reconnect guidance. It used synthetic
content and an in-memory save barrier. Autosave integration tests use actual Plate
history/autosave with a mocked transport. These do not establish authenticated
Cloudflare deployment or paid model-provider behavior.

## Follow-on work

- Authenticated remote MCP with user/document scopes and live-session arbitration.
- An external Underleaf plugin with reusable agent-side skills, if needed.
- Other-app computer use in a separate browser/desktop sandbox.

[OpenAI site tools (WebMCP)](https://learn.chatgpt.com/docs/webmcp) documents the
external host contract.

## Default access update

Read/edit access is now automatic in supported browsers. The persistent panel,
checkboxes, and consent state were removed. Automatic lifecycle tests cover native
read/edit/save, unsupported hosts, navigation with and without unregister, StrictMode,
registration errors, unmount cancellation, and an invisible component with Stop in
the existing command palette. Browser smoke and final checks are recorded below.

The default-access update passed TypeScript, all 59 focused tests across eight
files, test-tier inventory, production build, and bundle budgets. The editor static
closure remains 690.3 KiB gzip. The real in-app browser automatically discovered
all six tools with `writable: true`, showed no floating panel, returned
`TOOL_UNAVAILABLE` on the home page, and regained read/edit access after returning
to the editor without toggles, duplicate registration, or a reload. The smoke
checked access/lifecycle without changing the document's content.
