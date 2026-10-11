# Underleaf external agent tools — implementation plan and usage

## Goal and scope

Let external agents such as Codex use the open Underleaf editor efficiently while
preserving native V2 Plate content, user edits, document identity, and normal saves.
Workflows and skills belong to the external agent. Underleaf exposes document
capabilities and user controls; it has no built-in skill catalog or skill picker.
The existing Underleaf chat remains available with its original document tools.

The release includes shared native document operations, a guarded live-document
service, a feature-detected WebMCP adapter, accessible activity/review/undo controls,
and regression tests. Remote authenticated MCP and operating other apps require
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
6. Register only in compatible top-level browsers. Revoke retained callbacks on
   disable, navigation, or unmount; unregister where the host supports removal.
7. Offer separate read/edit consent, human-readable progress/errors, Stop, Review
   changes, and Undo. Protect later user edits and leave ordinary unsupported
   browsers' editor behavior unchanged. Load the optional controls/service in a
   separate chunk only when top-level WebMCP support is present.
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
- Revoked callbacks cannot access the document, including hosts without unregister.
- Keyboard and screen-reader users can control access, stop, review, and undo.

## Using external agents

Open a loaded draft in a compatible top-level Codex browser. Expand **Live page AI
tools**, enable document read access, and separately enable **Allow AI edits** when
editing is intended. Ask Codex to work on that browser tab. The browser discovers:

| Tool | Purpose |
| --- | --- |
| `getDocumentContext` | Current identity/revision, compact manifest, bounded metadata |
| `readDocument` | Up to 20 native nodes by ID/range, with truncation indicated |
| `applyDocumentChanges` | Validate/apply an atomic batch and verify the save barrier |
| `compileDocument` | Compile the captured revision with bounded diagnostics |
| `showChanges` | Review native content/metadata changes since connection |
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

Disabling tools revokes callbacks immediately. The tested Codex browser lacks a
removal API: inactive tools can remain listed until a full page reload, and
reconnecting requires reloading. The panel explains this limitation. Browsers
without WebMCP do not display the panel.

## Verification record

The initial implementation used three GPT-6 Luna agents at maximum reasoning effort,
followed by parent review and corrections for registration races, bounded metadata,
stale results, save failure/retry behavior, delayed Plate bookkeeping, and history.
The service baseline is captured on explicit connection rather than validating a
full document for disconnected users.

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
