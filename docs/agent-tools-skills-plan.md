# Underleaf agent tools and skills — implementation plan

## Goal and release scope

Make Underleaf usable by Codex in a live browser and give Underleaf's own agent reusable document workflows. Both paths must preserve native V2 Plate content, document identity, user edits, normal saves, and verification. Ship a working first release, not an unconnected scaffold.

This release includes a shared document operation implementation, guarded live-document tools, a feature-detected WebMCP adapter, an editor activity/control surface, three curated skills, built-in agent skill discovery/loading, and regression tests. A standalone authenticated remote MCP server, third-party executable skill installation, and a browser/desktop sandbox for operating other apps are follow-on releases: they require separate account/session and execution infrastructure. They are not necessary for an agent to work with the open Underleaf editor.

## Existing foundations

- Plate owns live content and history; metadata and persistence live in the document store.
- V2 schemas enforce canonical shapes and unique recursive node IDs.
- Existing agent tools target stable top-level node IDs and stage changes before committing.
- Existing commit flow detects conflicts, verifies applied content, saves, and compiles.
- Electron already exposes bounded typed capabilities; this release does not introduce arbitrary renderer execution or native IPC.

## 1. Shared document actions

1. Extract reusable native content/metadata operation validation and application into runtime-neutral modules. Keep template selection and provider-specific behavior in their existing adapters.
2. Reuse this implementation in the server agent and live-page tools; avoid independent editing algorithms.
3. Expose bounded context/read, batch edit, compile, change-review, and guarded undo actions. Reads include identity, revision/digest, publishing settings, variables, and a compact manifest.
4. Batch edit inputs require document identity, expected revision/digest, and an operation ID. Validate every operation against a private working copy before changing Plate. Reject the entire batch on failure.
5. Apply one batch through the existing snapshot/history mechanism. Verify the resulting live state. Await the save barrier and report application and persistence separately when saving fails.
6. Keep a bounded deduplication cache per editor session. Identical retries reuse the outcome; reuse of an ID with different arguments is rejected. Prevent concurrent mutations and never retry an applied edit as a new edit because saving failed.
7. Recheck document identity, locks, cancellation, and revision at execution boundaries. Reads must use current editor content rather than an old cloud snapshot. Block mutation during built-in agent work or conflict recovery.
8. Tie compilation to its captured document state; a successful compile of an older revision must not verify a newer document.

## 2. Live browser integration and UX

1. Register tools only when `document.modelContext.registerTool` is available. Register in the top-level editor page, clean up on document changes/unmount, and prevent stale callbacks from operating another document.
2. Use narrow JSON schemas, explicit side-effect descriptions, read-only hints, and structured error/results. Route every call through the guarded action service.
3. Integrate the service with Plate, document metadata, the existing save barrier, and Typst compilation. Keep heavy export/compiler modules lazy where possible.
4. Show human-readable activity and results in a compact accessible panel, with Stop, Review changes, and Undo. Undo must refuse to overwrite edits made after the agent result. Stop aborts pending work; already-applied changes remain visible and recoverable.
5. Provide an explicit user control to enable/disable live-page editing. Read access must obey the loaded document/session boundary. Do not expose publishing, sharing, filesystem, terminal, or arbitrary script tools.
6. Keep normal editor behavior unchanged in browsers without WebMCP. Add an accessible editor name and status announcements; use existing visual styles and Phosphor icons.

## 3. Curated skills for Underleaf's agent

1. Add a versioned runtime-neutral catalog: Academic report, Improve document, and Check PDF layout.
2. Each skill has a clear trigger, short description, required existing tools, bounded instructions, and honest verification requirements. Compilation checks validity; visual layout claims require actual visual evidence.
3. Add `listSkills` and `readSkill` tools to the built-in agent, with strict validation and a small catalog in the system prompt. Load full instructions only on demand. Support explicit invocation by stable skill ID without rewriting the user's document request.
4. Add an accessible skill picker to the agent composer with an active choice and brief description. Preserve queue/steer behavior and display the actual user's intent.
5. Skills are trusted bundled data only. No user-provided scripts, permission escalation, arbitrary downloads, or silently executed imported packages.
6. Test catalog validity, unknown IDs, bounded output, server tool integration, prompt construction, and client selection behavior.

## 4. Review and verification

1. Delegate three non-overlapping implementation areas to GPT-6 Luna at maximum reasoning effort: shared action/service core; browser/editor integration; skills/server/composer integration.
2. Agents write meaningful tests but do not run concurrent Vitest processes or commit independently. Coordinate shared interface changes before editing another agent's files.
3. Review the combined diff for validation bypasses, stale closures, races, duplicate execution, unintended content loss, undo behavior, leaked data, false verification, inaccessible controls, and accidental dependency growth.
4. Run typecheck → complete test run → production build in order. Also validate test tiers and architecture. Run focused pipeline coverage if serialization/template/escaping code changes.
5. Perform a browser smoke test when an available local session permits it; otherwise document the remaining real-host WebMCP verification explicitly. Do not claim a supported-host test from jsdom mocks.
6. Fix failures and repeat affected verification. Record actual test counts and limitations below, then commit only this work in the isolated `codex/agent-tools-skills` branch.

## Acceptance scenarios

- An agent reads unsaved content and edits a node by stable ID without flattening marks, nested nodes, or media metadata.
- A stale revision, wrong document, locked editor, unknown action, invalid node, duplicate descendant ID, or invalid batch is rejected without changes.
- Identical concurrent/reconnected retries apply once; operation-ID misuse fails.
- Save failure reports that edits are applied but not persisted, and a retry cannot duplicate those edits.
- Document navigation or cancellation during save/compile cannot operate or verify the next document.
- Undo restores the whole batch including metadata, and refuses when newer edits would be overwritten.
- Disabling tools/unmounting revokes callbacks immediately and unregisters tools where the host supports removal; retained callbacks cannot mutate the page.
- The built-in agent discovers a skill, loads its instructions, executes existing native tools, and compiles before completion.
- Keyboard and screen-reader users can choose skills, inspect progress, stop work, and review/undo results.

## Follow-on releases

- Remote MCP: authenticated user/document scopes, explicit draft version concurrency, live-session arbitration, artifact export/download, and a packaged Underleaf plugin with skills.
- Imported skills: manifest/schema checks, provenance/version pinning, capability review, and a separate sandbox for any executable resources.
- Other-app computer use: isolated persistent browser runtime, origin/action policies, consequential-action confirmation, step/time/cost budgets, screenshots, cancellation, and outcome-based evaluations.

## Implementation and validation record

- Implementation was delegated to three GPT-6 Luna agents at maximum reasoning effort
  in an isolated worktree. The parent reviewed the combined code and corrected
  registration cleanup races, partial-failure cleanup, prompt parsing, stale revision
  handling, bounded metadata, delayed Plate bookkeeping, and history-aware undo.
- TypeScript checks passed for the renderer, Electron, and Cloudflare functions.
- Architecture and test-tier inventory guards passed without changing their baselines.
- Real Codex browser smoke passed native read/edit, save confirmation, compact review,
  whole-batch undo, identical retry deduplication, protection of later user edits,
  current-revision Typst compilation, revoked callbacks, and reconnect guidance.
  The existing compilation pipeline returned success with no diagnostics.
- The review baseline is captured on explicit connection; disconnected users incur
  no full-document service validation or comparison work.
- The complete test suite passed: 3,994 tests across 443 files. It covers the
  service, real Plate history/autosave integration, browser registration lifecycle,
  skill contracts and composer behavior, and existing regression suites.
- The production build passed. Bundle budgets passed without baseline changes:
  shell 162.3 KiB, editor 700.0 KiB, and global CSS 48.9 KiB (gzip). The total unique
  chunk size grew 18.0 KiB against the checked-in reference. Existing large-chunk
  warnings remain visible in the build output.
- The final diff passed whitespace checks. No document export serialization or
  template escaping code changed, so the dedicated pipeline coverage run was not
  required; existing pipeline tests passed in the full suite.

## Using the release

In Underleaf's chat, choose a **Built-in skill**, enter the request, and send it.
The choice applies to that accepted request, including queued or steering requests.
The agent receives a stable invocation marker and retrieves the bundled instructions
with `readSkill`. Rejected submissions retain the choice; a newer choice made while
submitting is preserved.

For an external assistant, open a loaded draft in a compatible top-level browser.
Expand **Live page AI tools**, enable document read access, and separately enable
**Allow AI edits** when editing is intended. The browser discovers six tools:

| Tool | Purpose |
| --- | --- |
| `getDocumentContext` | Current identity, revision, compact manifest, and bounded metadata |
| `readDocument` | Up to 20 complete native nodes by ID or range, with a truncation flag |
| `applyDocumentChanges` | Stage and apply an atomic batch, then verify the normal save barrier |
| `compileDocument` | Compile the captured revision and return bounded diagnostics |
| `showChanges` | Review native node and metadata changes since the service baseline |
| `undoDocumentChanges` | Undo the latest batch while its exact applied revision remains current |

Read before editing, retain the returned document ID and revision, and send a unique
`operationId` with the batch. Each batch item is `{ name, args }` using `insertNodes`,
`replaceNode`, `removeNodes`, `moveNodes`, `setTitle`, `setPublishing`, or `setVariables`.
Use complete native Plate nodes and preserve their stable IDs. After a successful
edit, compile the current revision and inspect changes. Check both `applied` and
`saved`: an applied edit can remain visible when saving fails. Repeat the same
operation ID and arguments to retrieve its cached outcome without applying twice.
The cache is bounded and belongs to the live editor session, not durable storage.

Stop cancels pending work; it does not erase changes already applied. Review and
undo remain available after intervening read/compile calls. Undo refuses newer user
edits. Turning tools off revokes callbacks immediately. Browsers with a removal API
also unregister tools. The tested Codex browser currently lacks that API: inactive
tools can remain listed until a full page reload, and reconnecting requires reloading
the page. The panel explains this instead of attempting duplicate registration.

The browser smoke document uses synthetic content and an in-memory save barrier.
Persistence integration tests exercise the actual autosave hook with a mocked
transport. These checks do not establish authenticated Cloudflare deployment or
paid model-provider behavior; those remain deployment checks.

## Reference contracts

- [OpenAI site tools (WebMCP)](https://learn.chatgpt.com/docs/webmcp)
- [OpenAI plugin skill concepts](https://developers.openai.com/plugins/concepts/skills)

These document external host contracts. The app's bundled skill catalog is a native
Underleaf contract; this release does not claim to install Codex plugins or arbitrary
external SKILL.md packages into Underleaf.
