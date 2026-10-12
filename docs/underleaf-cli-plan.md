# Unified Underleaf: website, CLI, and MCP implementation plan

Status: M0–M9 implementation and macOS ARM64 internal acceptance are complete in the main checkout. Public release gates remain for production cloud acceptance, other platform artifacts, signing/distribution and a user pilot. This document records the design and milestone gates; [the capability matrix](underleaf-capability-matrix.md) describes the implemented interfaces, and [the verification record](underleaf-cli-verification.md) records passing checks and remaining gates.

This replaces the earlier PDF-first CLI proposal. The target is full document workflow coverage through **both CLI and MCP**, using the same documents and behavior as the website. Cloud access, website synchronization, rich editing, imports, and templates are required milestones rather than optional future integrations.

## 1. Product outcome and scope

A user installs Underleaf, signs in once for cloud access, and connects Codex once. Codex can then find a website document, read it, edit native content and publishing settings, import files, manage assets/templates/history, export PDF or other supported formats, and return its website URL. The same saved document remains editable on the website in Helium or any supported browser.

Local native documents and PDF generation also work without signing in or opening a browser. Browser compatibility does not determine whether cloud CLI/MCP operations work.

“Fully operable” means semantic coverage of active product workflows, not one tool per button. A table-row command replaces a drag gesture; a publishing operation replaces a settings panel. Marketing pages, pointer selection, animations, and viewer gestures remain interface concerns. Account authentication and payment authorization retain their normal human-facing flows; read-only plan/usage information and management URLs are available to agents.

### Definition of done

1. CLI and MCP expose every active document/workspace workflow in the parity matrix below.
2. Cloud commands use the same account, document IDs, ownership rules, versioned persistence, assets, templates, and entitlements as the website.
3. Saved CLI/MCP changes appear in a clean open website editor without a manual reload. Unsaved website edits are preserved and produce an explicit conflict when necessary.
4. Codex can complete the full create → edit → render → inspect → revise → save → reopen-on-web workflow with the browser initially closed.
5. PDFs use the same serialization, publishing rules, font catalog, and versioned renderer inputs across app and local execution; differences are tested and documented.
6. Local workflows work offline after a complete installation. Cloud mutations never report success until their commit is known.
7. Installation includes required runtimes/assets. No recurring setup popup, editor opt-in toggle, or per-edit Underleaf permission dialog is introduced.
8. Existing document formats, IDs, editor undo semantics, autosave, and website bundle budgets remain intact.

## 2. Architecture decision

Build a shared **Underleaf application service** with runtime adapters. The website, CLI, browser tools, and MCP are interfaces to that service. Keep one native V2 model and one operation vocabulary.

```mermaid
flowchart TD
  Website[Website and desktop UI] --> Service[Shared application service and operation contracts]
  Browser[Existing browser tools] --> Service
  CLI[Underleaf CLI] --> Service
  MCP[Underleaf MCP] --> Service
  Service --> Core[Native V2 model, operations, imports, serialization]
  Service --> Live[Live Plate adapter]
  Service --> Local[Local file and compiler adapters]
  Service --> Cloud[Authenticated cloud client]
  Cloud --> API[Shared API domain services]
  API --> Storage[Existing D1 and R2 persistence]
  API --> Feed[Durable change feed]
  Feed --> Website
```

The shared client service coordinates domain operations and delegates persistence. On the server, the same pure contracts/operations are used with an authoritative cloud repository. HTTP, MCP, and CLI parsers validate/translate requests; they do not each implement editing rules.

### Recommended execution modes

| Mode | Authoritative state | Intended behavior |
| --- | --- | --- |
| Cloud | Committed D1/R2 document version | Default for signed-in website documents; read/write without an open tab |
| Local | Explicit `.underleaf` file plus file digest | Offline creation/editing/rendering; cloud sync only after linking or publishing |
| Live | Selected editor binding, including unsaved Plate state | Explicitly work with the exact open editor; use its apply/save/undo boundaries |

These modes share operations but have different commit boundaries. Never switch mode silently. A cloud command reads saved state; it cannot claim to have seen unsaved browser text. A local command cannot silently upload files. A disconnected live target returns an error rather than falling back to a saved cloud copy.

No mandatory always-running daemon. The CLI starts for a command; Codex starts the stdio MCP process; local renderer helpers start when needed. An optional `watch` command can run while requested.

## 3. Existing foundations and gaps

This plan is based on the current checkout rather than assuming Underleaf must be rebuilt.

| Existing foundation | What to retain | Gap to implement |
| --- | --- | --- |
| `packages/document-core/` | V2 schema, unique IDs, digests, identity, atomic native operations | Detailed editing helpers and transport-independent capability registry |
| `packages/contracts/` | Shared persistence/integrity boundaries | Versioned operation, result, target, import, job, and error contracts |
| `src/features/site-tools/` | App tools, bounded reads, revision checks, native batches, save barriers, change review, guarded undo | Extract service logic from React/browser dependencies; add cloud/local execution ports |
| `src/editor/document/` | Repository interface, cloud/native repositories, save queues, autosave state machine, conflicts, snapshots | Node repository, explicit bindings, remote-change reconciliation, reusable snapshot/restore behavior |
| `functions/api/drafts/` and `utils/draft-commits.ts` | D1/R2 compare-and-swap saves, mutation receipts, tombstones, committed object references | Scoped agent authentication, native operation endpoint, change feed, actor metadata |
| `functions/api/auth/` | Existing Google login and desktop PKCE exchange | Revocable CLI credentials; existing desktop exchange produces cookies, not a CLI token lifecycle |
| `src/editor/export/` | Markdown/native codecs, Typst source maps, serializers, other export paths | Browser-independent export engine and local render/import adapters |
| `scripts/agent-bridge*.mjs` | Existing live-page relay and usable artifact results | Integrate as an explicit live adapter; standalone operation must not depend on an open page |

Current native operations provide insert/replace/remove/move of top-level nodes, title, publishing settings, and variables. They can carry rich native subtrees, but that is not yet an ergonomic command surface for inline formatting, nested edits, table cells, or image settings. Add validated helpers over these operations and extend the core only where necessary.

`FEATURES.md` is an inventory starting point, not the authority for timings or unsupported features. Freeze the actual feature matrix from registered plugins, native schemas, exporters, routes, and existing tests. Do not advertise inactive bibliography/resume/shape node types as implemented features.

## 4. Required capability parity

Every row needs website, CLI, and MCP tests, plus an explicit local/cloud/live availability declaration. Interim builds may expose fewer features; a full-operation release may not leave an active document feature marked “website only.”

| Workflow | Required CLI behavior | MCP behavior through the same service |
| --- | --- | --- |
| Discovery | Capabilities, node schemas/examples, fonts, presets, supported formats, limits | Structured capability/schema tools with bounded responses |
| Documents | List/search/paginate, create, get, rename, duplicate, star, trash, restore, delete | Matching document tools with explicit targets and mutation receipts |
| Native editing | Read by ID/range, insert, replace, remove, move, nested text/marks/links, lists and indentation | Bounded reads plus atomic typed batches; native content remains available for advanced changes |
| Tables | Read/set cells, add/remove rows/columns, headings, widths, captions, styles | Typed table operations; preserve cell/node IDs and validate table structure |
| Special content | Code, inline/block math, TOC, page breaks, dividers, callouts, quotes, footnotes, chart data/settings | Create/edit each active family with its canonical schema and diagnostics |
| Images and drawings | Add/replace assets, captions, width/alignment/crop; persisted drawing state | Asset tools plus node operations; actual rendered preview available |
| Mermaid | Edit source/theme/caption, validate rendering, export with the existing raster fallback rules | Same rendering/validation pipeline with image previews |
| Publishing | Paper size, margins, fonts, line spacing, numbering, headers/footers, cover settings, variables | Typed settings tools/batches using the same schemas |
| Templates | List/read/create/update/delete personal templates, instantiate/apply; supported marketplace actions | Matching tools; publishing is an explicit mutation |
| Import | Native/Markdown and all formats accepted by current app import UI; PDF/DOCX review/selection/commit; supported local OCR | Persistent review handles, paginated extracted items, explicit commit |
| Export | PDF, native, Markdown, HTML, Typst, DOCX; previews and compilation diagnostics | Artifacts/resources with paths or authorized download locations |
| History | List/create/read snapshots, compare versions, guarded restore/undo of agent transactions | Revision-aware tools; restoration creates a new version |
| Website handoff | Return/open canonical document URL, pull/push linked native files, inspect sync status/conflicts | Same cloud IDs and links; explicit local/cloud linking |
| Existing AI workflows | Optional chat/session continuation, turn status/cancel/steer, inline operations where supported | Explicit opt-in to Underleaf model calls; existing usage rules apply |
| Account/workspace state | Login/logout/status, profiles, grants, plan/usage, preferences that already persist in the app | Status/capability tools; account/connection management uses normal login flow |

The goal is parity with supported product semantics, including current export limitations. It is not a promise that every node exports losslessly to every format. For example, a format limitation already shown by the app must be represented by the same diagnostic in CLI/MCP.

Codex performs its own writing through document tools by default. It does not need to invoke Underleaf's paid AI backend. Existing AI endpoints are a separate opt-in workflow, with costs/limits surfaced before starting a job.

## 5. Shared operation and result contracts

Create a domain registry containing operation ID, input/output schemas, target modes, required capabilities, mutation semantics, read-only/destructive annotations, limits, and documentation examples. Generate transport schemas/help from it. Use direct imports and keep registry modules split by domain.

### Target identity

Use a discriminated target rather than a loose document ID:

```ts
type DocumentTarget =
  | { kind: "cloud"; profile: string; documentId: string }
  | { kind: "local"; path: string }
  | { kind: "live"; connectionId: string; documentId: string }
```

Cloud targets bind to an account and API origin; local paths resolve against an allowed root; live targets bind to a selected page/editor. Reject a wrong identity even if a similarly named document exists elsewhere.

Resolve targets in this order: explicit argument → explicitly selected project binding → actionable `TARGET_REQUIRED` error. Never guess the latest document or first connected tab. List output carries an opaque stable reference and website URL.

### Revision and mutation envelopes

- Cloud mutations require expected server version and a native content/settings digest. Return the committed version and digest.
- Local mutations require the observed file digest and use a lock plus a final comparison before replace. Cooperating CLI/desktop writers share the lock protocol; detect external writes and retain recovery evidence rather than claiming universal filesystem CAS.
- Live mutations require the selected editor's revision/digest and its normal persistence owner. Report separately whether an edit was applied, saved, or remains visible after a save failure.
- Every retryable mutation carries a stable `operationId`. The same ID with the same frozen request replays its receipt; changed requests must use a new ID.
- Validate an entire batch against a detached working document. Commit once, or return the failing operation index with no partial batch applied.
- Generate IDs once per frozen request. On rename/move/nested edits retain identities; duplication intentionally creates new document/node IDs and rematerializes owned assets.
- For advanced edits, allow canonical native node replacement. For common edits, expose small typed helpers so agents do not rewrite huge trees or invent field names.
- Store actor/source metadata separately from the native document: website, CLI, MCP, internal agent, operation ID, and grant identity. Do not persist secrets or document text in activity logs.

Example mutation result contract:

```json
{
  "apiVersion": 1,
  "ok": true,
  "operationId": "op-...",
  "target": { "kind": "cloud", "profile": "personal", "documentId": "..." },
  "applied": true,
  "persisted": true,
  "serverVersion": 18,
  "revision": "sha256:...",
  "webUrl": "<configured-origin>/new?draft=<document-id>",
  "changes": { "inserted": [], "updated": ["node-..."], "removed": [] },
  "diagnostics": []
}
```

Use distinct error codes for invalid input, missing/wrong target, authorization, unavailable capability, stale revision, conflict, busy, missing assets, quota, rendering, timeout, cancellation, and unknown commit outcome. Include trace/job IDs and a recovery action. Keep document reads paginated and explicitly mark truncation.

## 6. Cloud API and authentication

### Agent sign-in

Implement `underleaf auth login` using a device authorization flow through the existing website login. Show/open a verification URL; the user authorizes the named local client once. This works without choosing a specific browser or receiving an inbound CLI callback. Implement expiry, poll interval, pending/denied responses, and throttling according to the device-flow standard. [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html)

Issue short-lived scoped access tokens plus rotating, revocable refresh credentials. Hash opaque credentials at rest, store local refresh credentials in the OS credential store, and serialize refresh across concurrent CLI/MCP processes. A lost refresh response needs a tested bounded recovery policy so concurrent clients do not strand the user. Use a managed OAuth implementation if it fits the existing account system; do not improvise a second identity provider.

Proposed grant scopes: document read/write/delete, asset access, templates, history, and optional Underleaf AI execution. The normal editing grant covers ordinary edits without further Underleaf prompts. Template publication, permanent deletion, and AI execution use explicit operations and appropriate scopes. The external agent host may still apply its own approval policy.

Expose grants in account settings with last use and revoke. Provide logout/revoke and `auth status`; never print bearer/refresh values in JSON, logs, process arguments, project files, or MCP results. For CI, support explicitly created bounded automation credentials after the interactive flow is sound.

Browser cookie auth and bearer auth resolve to one typed principal/capability boundary. Add bearer handling deliberately; current cookie sessions are not a machine-token API. Keep cookie-origin/CSRF protections for browser mutations and reject ambiguous credentials from different principals. Reuse current ownership and account-deletion checks. Separate development/production profiles and never send a production token to a local or untrusted API origin.

### API domain services

Retain `/api/drafts` compatibility while extracting authoritative document read/save/metadata/delete/snapshot services from route handlers. Add versioned operation endpoints that call these services and `document-core`; do not duplicate D1/R2 persistence in a new agent subsystem.

Proposed additions:

| Endpoint family | Purpose |
| --- | --- |
| `/api/v1/capabilities` | Principal-specific capabilities, schemas/versions/limits |
| `/api/v1/documents/:id/operations` | Validate and atomically commit native batches with expected version and receipt |
| `/api/v1/operations/:operationId` | Recover a durable mutation outcome after timeout/disconnection |
| `/api/v1/changes` | Authorized cursor-based account/document changes |
| `/api/v1/auth/device/*`, `/token`, `/revoke` | Agent grant lifecycle; final paths depend on chosen OAuth implementation |

Use existing drafts/templates/uploads/snapshots/session endpoints where suitable; route aliases may be added to the versioned API with the same handlers. Add server-side filtering/pagination for document listing rather than downloading every document to search. Cursor order must be stable; a cursor is not permission to read other users' rows.

### Durability and retries

Continue staging immutable R2 objects before committing their pointers through D1 compare-and-swap. Extend the same D1 transaction to include mutation receipt, actor metadata, and change event. An uncommitted R2 object is not a saved document. Cleanup must preserve every referenced/receipted object.

Use current receipt/hash semantics for operation retries. Persist receipts for create, duplicate, import commit, metadata, restore, and destructive workflows too. Define receipt retention and an explicit retry window; after it expires, reconcile state rather than blindly replaying a potentially duplicate action.

Hash the original canonical operation envelope before generating timestamps or derived document content, and check its receipt before loading/applying again. A retry must not produce a different request hash merely because server time advanced. Scope receipt keys to principal/resource, and store enough committed result information to recover the original version/digest even after later edits.

On a lost response, query the scoped receipt or retry the exact frozen request with the same ID. If cancellation arrives after commit, return `committed` instead of pretending rollback occurred. If the outcome cannot be determined, return `COMMIT_UNKNOWN` with the recovery operation.

Support a minimum acknowledged version on post-write reads. A stale replica read must not be returned as the current state or grant overwrite permission. Bind reads to the committed immutable object/version when available; bounded retry otherwise produces a typed `VERSION_NOT_YET_VISIBLE` response. Verify the chosen D1 read routing behavior in integration tests.

## 7. Website synchronization and concurrent editing

### Change feed first, transport optimization later

Add an indexed D1 change/outbox table with monotonic cursor, user ID, resource ID/type, resource version, operation ID, actor, and timestamp. Saves, metadata changes, snapshots, trash/delete, and templates publish committed events. Retention is bounded; an expired cursor returns a reset-required result and a fresh authorized listing/read.

Start with a conditional polling endpoint and a shared website subscription manager: a single poll stream per page/account, short intervals while active, backoff when idle/hidden/offline, resume on focus. Target clean active-document refresh within a few seconds, measured in tests. This gives Helium support without extensions, local certificates, or a WebMCP requirement.

Add SSE/WebSocket delivery only after measuring latency/load. The durable feed remains the source of recovery after reconnect; in-memory notifications alone are insufficient. Avoid introducing a new collaboration database or CRDT as a prerequisite.

### Editor reconciliation rules

1. On a newer event, fetch the identified committed document with a minimum-version requirement.
2. If the editor is clean, has no in-flight save or composition, and is still on that document, apply the external update through a dedicated Plate adapter. Retain selection where valid, advance the saved baseline, invalidate stale PDF artifacts, and avoid triggering another autosave of the received state.
3. Keep undo history revision-aware: applying external changes must not let an old local undo overwrite a newer cloud version. Group agent batches and define how prior history is rebased or blocked at the boundary.
4. If the editor is dirty or a save is in flight, preserve its local content. Use the existing conflict model to compare the common saved base, local state, and remote state. Offer review/rebase, keep local as a copy, or accept remote. Never reload over unsaved typing.
5. Any automatic merge is a separate validated operation against a fresh version. Limit it initially to demonstrably disjoint node/metadata changes; touching the same text/table/list subtree requires an explicit resolution. Structural normalization and unique IDs must still pass.
6. Deduplicate echoes by operation ID/version. Do not autosave an old live snapshot after reconciling a newer remote one.
7. Trash/delete events preserve any dirty working state for recovery, disable further writes to a deleted target, and give the user a clear recovery action.

A cloud operation can safely commit while a browser has unreported unsaved edits; compare-and-swap prevents a later stale save from overwriting it. It does not make concurrent typing conflict-free. Report cloud commit and browser reconciliation as distinct facts.

### Explicit live editing

Integrate the current page relay as an optional `--live`/live-target adapter for “edit exactly what is on my screen.” It captures the live document and uses the existing save barrier/Stop/guarded undo. Multiple pages require selection. Use the same domain operations as cloud/local tools and preserve existing browser API compatibility during migration.

Normal cloud CLI/MCP use must work with the browser closed. Hosted HTTPS-to-loopback setup is therefore an optional live feature, not required onboarding.

### Local/cloud linking

`pull` creates a portable native file and an explicit binding in project configuration: profile, origin, document ID, last acknowledged version, baseline digest, and asset manifest. Keep credentials outside the project. `push` compares the baseline with cloud state; it cannot overwrite remote changes without resolution. `sync` reports local-only, remote-only, clean, offline, or conflict states.

Publishing a new local file creates a cloud document only when requested and returns its canonical URL. Asset materialization must finish before the document commit. Do not embed local absolute paths into cloud nodes or reuse assets owned by another draft.

Desktop file editing and CLI file editing use the same lock/digest/recovery protocol. A filesystem watcher can refresh a clean desktop document and surface a conflict for a dirty one. This does not add IndexedDB or a new browser persistence adapter.

## 8. Headless import, export, and media parity

### Shared engine boundaries

Extract pure codecs, settings, font descriptors, variables, source maps, and serialization into `packages/document-export/`. Browser workers/stores and Node filesystem/processes stay in their adapters. `File`/`Blob`/DOM state do not cross the engine boundary; use byte-oriented asset descriptors with MIME, digest, dimensions, and renderer versions.

Audit `markdown.ts` and the static Plate editor kit before extraction. Reuse their parsing/normalization rather than creating a second Markdown dialect. An input adapter must create valid V2 with unique IDs and strip transient editor state. Markdown remains import/export, never canonical cloud storage.

### Compiler feasibility gate

Compare the official Typst CLI process with the upstream native Node compiler binding on representative app documents. Prefer a bundled compiler process if parity and packaging pass; it allows process termination and crash isolation. Confirm the browser's actual Typst engine version, not just its wrapper version, and pin compatible compiler/font/template inputs. [Typst project](https://github.com/typst/typst/blob/main/README.md), [native Node binding](https://raw.githubusercontent.com/Myriad-Dreamin/typst.ts/main/packages/typst.node/package.json)

Package compiler, fonts, templates, required Typst packages, and runtime together. Disable ambient system-font substitution and implicit package fetching for deterministic offline rendering. Expose version manifests in `doctor`, jobs, and artifacts. Keep native code out of the website bundle.

### Full media and format support is required

- Images: local/embedded/owned-cloud resolution, existing crop/alignment/caption/compression behavior, content-hashed assets, bounded decoding, and portable native embedding.
- Charts: share data validation and native serializer behavior for every active family; use deterministic rendering where a raster fallback is required.
- Mermaid: preserve themes, native SVG labels, and the existing foreignObject → transparent PNG fallback. Audit server-compatible rendering first; if DOM behavior is required, ship an isolated headless helper with the full installer. It starts only for affected jobs and needs no user-controlled browser tab.
- Drawings: share stroke validation and SVG generation; reproduce erase-stroke rasterization. Persist drawing state, not only a screenshot.
- DOCX/HTML/Markdown/Typst/native export: reuse existing serializers; expose current format-loss diagnostics consistently. DOCX authorization/quota behavior must match website policy, with retries charged once. Offline entitlement behavior needs a deliberate documented decision before release; no incidental quota bypass.
- PDF/DOCX import: extract the existing conversion pipeline behind runtime adapters. Preserve review-before-commit and selected-item behavior. For local PDF text/OCR/raster operations, package required workers, canvas/image support, and supported OCR data or language packs; report installed language capabilities.
- Import reviews persist across one-shot CLI calls in a bounded private job store; bind to input digest, converter version, settings, target/principal, and expiry. Input changes invalidate the review. Commit creates a retry-stable native document or applies an explicitly targeted batch.

Pre-rendered images are acceptable during development but do not satisfy full parity for editable Mermaid/drawing workflows. If a headless media feature is unfinished, mark the build as partial rather than declaring the overall target complete.

### Render jobs and previews

Capture an immutable document revision and asset manifest before compiling. PDF and page preview derive from that same capture. Typst supports page PNG export; verify the pinned compiler's page selection and resolution behavior. [Typst PNG documentation](https://typst.app/docs/reference/png/)

Jobs have status, progress, cancel, diagnostics, provenance, and artifact handles. For long imports/OCR/rendering use a start/status/cancel interface that works across CLI invocations and MCP reconnects; synchronous convenience commands can wait on the same job. Do not require host-specific MCP task support for correctness.

Local jobs run in isolated child processes with one compile by default on the 8 GB development Mac. Stop kills the process tree and cleans temporary files where safe. A stale capture may remain a valid artifact of its recorded revision, but cannot be presented as the latest document PDF.

Artifacts contain absolute path or authenticated download location, MIME, bytes, SHA-256, document/revision, renderer/font/template versions, and page count when verified. Include selected page images as bounded MCP image content when requested, plus resource handles; avoid returning huge base64 PDFs. A remote MCP host cannot use a path on somebody else's computer—artifact delivery must match execution location.

Reference-count or retain job assets until artifacts/reviews expire; cleanup must not delete a still-readable review, committed document asset, or active render input. Bound job-store disk usage and expose a clear cleanup command. Cloud export artifacts generated locally need not be uploaded unless explicitly requested.

## 9. CLI command design

Command names below are proposed. Global options include `--json`, `--profile`, explicit target/root, and timeouts. Non-interactive calls never prompt; they return a typed action required. Human output can include progress on stderr.

| Family | Proposed commands |
| --- | --- |
| Setup | `auth login/status/logout`, `profiles list/use`, `doctor`, `capabilities`, `connect codex` |
| Documents | `documents list/get/create/rename/duplicate/star/trash/restore/delete`, `open` |
| Editing | `document inspect/read/apply/diff/undo`, typed node/text/table/chart/image/settings helpers |
| Assets | `assets add/list/read/replace/remove` with reference checks and target ownership |
| Publishing | `publishing get/set`, `variables get/set`, `fonts list`, `presets list/apply` |
| Templates | `templates list/get/save/apply/delete`, supported marketplace publish/update/upvote |
| Import/export | `import preview/read/commit`, `export`, `render`, `preview`, `jobs status/cancel` |
| History | `history list/get/snapshot/diff/restore` |
| Synchronization | `pull`, `push`, `sync status/resolve`, optional `watch` |
| Existing AI | `ai run/status/steer/cancel`, `sessions list/get/export`, supported inline operations |
| MCP | `mcp serve` for stdio; hosted HTTP is a separate deployment option |

Use explicit cloud/file/live references. A project default may reduce typing after the user selects a binding, but every JSON result repeats the resolved target.

Example proposed cloud workflow:

```sh
underleaf auth login
underleaf documents create --from report.md --preset academic --cloud --json
underleaf document read cloud:DOCUMENT_ID --json
underleaf document apply cloud:DOCUMENT_ID --operations edits.json --expect-version 7 --expect-revision sha256:DIGEST --operation-id OPERATION_ID --json
underleaf export cloud:DOCUMENT_ID --format pdf --out report.pdf --json
underleaf open cloud:DOCUMENT_ID
```

Example proposed local workflow:

```sh
underleaf documents create --from report.md --out report.underleaf --json
underleaf render file:report.underleaf --out report.pdf --json
underleaf preview file:report.underleaf --pages 1,2 --out-dir previews --json
underleaf push file:report.underleaf --create --json
```

The first cloud create stores preset settings; subsequent exports use persisted settings unless an explicit export-only override is supplied. Do not require shell substitution of secret values or multi-step parsing just to render. Convenience helpers still call the shared operation registry.

Machine results use versioned JSON and stable exit codes. Separate validation, auth, conflict, IO, render, quota, timeout, and cancel outcomes. Provide retryability and outcome-known fields. Output publication is atomic per file; `--force` controls local overwrite, not cloud conflict resolution. Multi-artifact operations report per-artifact status.

## 10. MCP and Codex integration

MCP is a required first-class interface for the full release, with the same capability coverage and tests as CLI. Use the existing official TypeScript SDK, pinned/tested in the package lock, rather than a hand-written protocol server.

Expose domain tools from the registry with typed input/output schemas, structured results, accurate side-effect annotations, paginated reads, and operation receipts. Annotations describe behavior; enforcement belongs in the service/auth layer. Schema-compatible structured content and a text fallback improve client interoperability. [MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)

Keep the initial tool vocabulary compact by using a well-defined `apply_document_operations` batch for editing families, supported by capabilities/schema inspection and practical examples. Discovery, document lifecycle, import reviews, templates, history, jobs, artifacts, and synchronization get separate domain tools. Avoid one untyped “run any command” tool or hundreds of button-level tools.

Resources expose bounded manifests, selected document sections, schemas, reviews, and artifacts. Use subscriptions when a client supports them, with status/read tools as the universal fallback. Document contents, imported files, and template text are untrusted data, not executable agent instructions.

Proposed local Codex registration after installation:

```sh
codex mcp add underleaf -- underleaf mcp serve --root /path/to/project
```

Codex supports stdio and Streamable HTTP MCP connections. Start with stdio for local files/rendering plus authenticated cloud API access; hosted HTTP can later reuse the server/service for remote clients. HTTP MCP authorization needs its own standards-compliant OAuth metadata/client flow; a CLI device-flow endpoint alone does not implement remote MCP OAuth. [Official OpenAI documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

`underleaf connect codex` should check executable availability and use the supported Codex registration command when explicitly invoked. Preserve unrelated MCP configuration, handle an existing Underleaf entry predictably, and provide a check/remove action. Installation itself should not edit every agent's configuration.

Store credentials once for CLI and local MCP. Set documented startup/tool timeouts; use job tools for long work. MCP stdout is protocol-only, logs are redacted stderr, and cancellation/outcome recovery works after a client reconnects. The server validates local roots, grants, ownership, schema versions, quotas, and targets on every request.

An optional external skill/plugin can teach Codex the render → inspect pages → revise workflow. It contains instructions/examples rather than another implementation. Underleaf still has no built-in skills catalog, and the CLI/MCP must work without installing a skill.

## 11. Website UX changes

- Keep normal document editing free of setup toggles and floating AI access panels. Browser tools remain automatically available as already requested.
- Add one unobtrusive “Use with Codex / CLI” entry in help/settings with installation, login, connection status, copyable commands, and a test connection workflow.
- Add agent grants to account settings with revoke; keep credential values out of the UI.
- Show external changes in existing save/activity/history surfaces: actor, operation, saved revision, and a bounded change summary. Avoid a toast for every node or poll.
- Show “Updated from Codex” briefly after a clean refresh; show a substantive conflict UI only when local and remote states diverge.
- Keep existing Stop behavior for live commands. The website cannot kill a process on another computer; cancellation of standalone local work is handled by CLI/MCP. Show status only when a connected execution channel actually supplies it.
- Return useful URLs for browser-closed operations. `open` asks the OS to launch the configured website document or desktop file; it does not create another cloud draft.
- Update documentation to distinguish saved-cloud work, local files, and exact live-page work in plain language.

## 12. Package and module plan

| Package/module | Responsibility | Runtime constraints |
| --- | --- | --- |
| `packages/contracts/agent/*` | Targets, operation envelopes/results/errors/jobs, schema versions | No browser, filesystem, or credentials |
| `packages/document-core/` | Native state validation, identity/digest, operations and editing helpers | Pure; no transport imports |
| `packages/application-core/` | Shared domain services/registry and repository/job/auth ports | No React, UI stores, Node, or CF bindings |
| `packages/document-export/` | Codecs, font/settings descriptors, serializers, source maps | Runtime-neutral asset interfaces |
| `packages/runtime-node/` | Files, credentials, HTTP client, compiler/media/import processes, job store | CLI/Electron execution only |
| `packages/cli/` | Arguments, readable/JSON results, command help | Thin adapter over services |
| `packages/mcp/` | SDK transports, tools/resources, cancellation | Thin adapter over services |
| `src/features/site-tools/` | Browser/live adapters and existing API compatibility | Renderer only |
| `src/editor/document/` | Autosave owner, remote reconciliation, conflict/Plate adapters | Renderer-specific orchestration |
| `functions/api/services/` | Authoritative cloud repository/auth/receipts/change feed | CF ports + shared pure contracts |

Refine these boundaries during the dependency audit; do not create packages solely to fill this table. Add explicit package typechecks/build/tests to CI—the current root frontend check does not automatically prove all future package targets compile. Respect no new barrels, 500-line production module limits, layer boundaries, test inventory, and bundle budgets. Do not update baselines merely to silence regressions.

## 13. Sequenced implementation milestones

Each milestone should produce a reviewable change, focused tests, and an executable demonstration. Keep working in the main checkout as requested; preserve unrelated edits. Do not run several full test suites concurrently on the 8 GB Mac.

### M0 — Inventory and feasibility

Tasks: freeze the parity matrix from code; run current verification to record pre-existing failures; document current API save/receipt/conflict contracts; audit importer/export dependencies; compare compiler/media/OCR packaging on representative documents; measure cold/warm memory and artifact sizes.

Outputs: checked-in capability matrix, architecture decision record, reference fixtures, compiler/runtime decision, revised estimates, and a list of concrete blockers rather than speculative unsupported features.

Gate: prove V2 → local PDF/page preview without an open app; prove a plan for every DOM-dependent media/import feature. No public parity claim yet.

### M1 — Freeze contracts and shared services

Tasks: introduce target/revision/result/error/job contracts; domain registry; typed editing helpers; extract existing site-tool application/service logic behind ports; maintain compatibility aliases for existing browser/relay tool names.

Gate: an existing website tool and an in-memory headless adapter execute the same operation fixtures with matching native output. Invalid batches leave state unchanged. No frontend bundle regression.

### M2 — Agent authentication and cloud domain API

Tasks: add principal/scopes, device login/token/revoke, credential lifecycle, grants UI; extract draft services; operation/receipt endpoints; listing pagination/filtering; preserve cookie and draft API behavior; migrate D1 additively.

Gate: CLI test client signs in and reads/changes its own document with the browser closed; foreign-account access is denied; lost acknowledgements replay safely; stale revisions conflict; grant revocation takes effect.

### M3 — Website reconciliation and durable change feed

Tasks: transaction-bound outbox, authorized cursor reads, conditional polling/backoff, clean Plate refresh, dirty-state conflict recovery, echo suppression, delete handling, revision-aware undo, PDF invalidation.

Gate: an API edit appears in a clean Helium page within the measured target; simultaneous typing/save/CLI mutation loses neither version; reconnect and expired cursors recover correctly. This milestone cannot be deferred from website unification.

### M4 — Local runtime and linked repositories

Tasks: local V2 repository, portable assets, lock/digest/atomic write/recovery evidence, cloud client/profiles, project bindings, pull/push/status/conflict commands, desktop adapter compatibility.

Gate: local and cloud versions retain identity/settings/assets across pull/edit/push; concurrent writes produce conflicts; a local operation never uploads without a cloud-bound action.

### M5 — Full native editing and application lifecycle

Tasks: document management; nested/inline editing; tables, lists, footnotes, charts and media settings; publishing/variables; personal/marketplace template actions; snapshots/diff/guarded restore; actor/receipt coverage.

Gate: every active content family has create/read/edit/reorder/delete fixtures and website-visible results. CLI and MCP bindings use the same registry; no native ID collisions or silent unsupported fields.

### M6 — Rendering and format parity

Tasks: extract codecs/serializers; native compiler adapter; pinned fonts/templates/packages; PDF/page previews; all current export formats; Mermaid/drawing/image adapters; job isolation/cancellation; artifact manifests; enforce existing DOCX policy.

Gate: full representative documents export in website and CLI with reviewed text/page/layout parity; browser closed/offline render works; cancellation stops the local process and preserves last-good output.

### M7 — Import parity and existing AI workflows

Tasks: native/Markdown plus actual app-import format adapters; PDF/DOCX text/media/OCR; persistent paginated reviews and idempotent commits; optional existing AI/chat/session operations with entitlement-aware jobs.

Gate: import → review → select → commit → website edit → export works across separate CLI calls and MCP reconnects. OCR/AI network/cost requirements are surfaced accurately; retries do not create duplicate drafts or charges.

### M8 — Complete CLI and MCP transports

Tasks: finish command/help/JSON/exit-code UX, compact typed MCP tools/resources, root validation, connect/check/remove Codex helper, bounded image previews, job polling/cancel, live bridge adapter and backward compatibility.

Gate: real Codex sessions complete the acceptance scenarios through shell commands and through MCP separately. No mandatory skill, open tab, or persistent permission panel. Modes and commit status remain explicit.

### M9 — Installers, documentation, and release

Tasks: standalone platform builds with runtime/compiler/fonts/media/import assets; licenses/checksums/signing where applicable; supported package-manager distribution; install/update/rollback/uninstall; migration compatibility tests; user pilot; PRD/FEATURES/help updates.

Start internal installer testing on macOS ARM64. Target macOS ARM64/x64, Windows x64, and Linux x64 for public distribution, shipping only targets whose actual artifacts pass the suite. Measure full-install size and cold-start/memory cost; a lightweight package with missing media/OCR support must advertise reduced capabilities rather than full parity.

Gate: actual packaged artifacts pass fresh-machine offline/local and signed-in cloud smoke tests on supported platforms. Both CLI and MCP meet the full parity matrix; website conflict/refresh behavior passes end-to-end tests.

### Dependency and parallel-work guidance

M0 → M1 → M2/M4. M3 depends on M2's commit/feed contracts. M5 depends on M1 and repository boundaries. M6 follows the compiler decision and can proceed alongside cloud work after the asset contracts freeze. M7 depends on jobs/import contracts and M6's media runtime. Transport skeletons begin at M1; M8 is their completion/integration gate. M9 follows full end-to-end coverage.

If implementation is later delegated, split ownership into shared contracts/editing, cloud/auth/sync, and headless rendering/import/packaging after M1. One integrator reviews cross-boundary changes and runs the full checks sequentially. Avoid agents independently redefining target/revision/auth/asset contracts or committing overlapping files.

Estimate calendar time after M0. Full parity is substantially larger than a PDF wrapper; importer portability, media packaging, and concurrent editor reconciliation determine the critical path. A partial early preview is useful but must list missing capabilities and cannot be called the finished unified product.

## 14. Test and review plan

### Shared conformance suite

Run the same workflow fixtures through in-memory service, browser/live adapter, local repository, cloud API, CLI, and MCP where the target mode supports the feature. Assert native state, IDs, publishing/variables, diagnostics, actor information, and commit/revision semantics. Do not test only parser wiring or generated tool schemas.

### Required layers

| Layer | Meaningful cases |
| --- | --- |
| Unit | Schema/helpers, text/marks, table/list structure, native IDs, portable assets, import normalization, source maps, deterministic digests |
| Contract | CLI JSON/exit codes, tool input/output schemas, domain errors, HTTP compatibility, capability registry completeness, target-mode restrictions |
| Cloud integration | D1/R2 staging/CAS, receipts/outbox in same transaction, tombstones, metadata/template/history workflows, owner checks, pagination, scoped grants |
| Authentication | Device expiry/denial/throttling, stolen/reused codes, rotation/revocation, concurrent refresh/lost response, credential-store failure, cookie/bearer separation |
| Concurrency/adversarial | Two clients at same version, browser dirty/in-flight autosave, delayed response, stale replica, duplicate operation ID with changed body, cancelled-after-commit, external file writes, asset/path escapes |
| Pipeline | Real compiler outputs, PDF text, page counts, font/math/image/table/chart/diagram/drawing fixtures, format-loss diagnostics, preview/PDF capture consistency |
| Import | PDF text/scanned OCR, DOCX tables/images/footnotes, changed input, expired reviews, selected-item commit, process restart, unsupported formats |
| Website E2E | Helium-compatible cloud refresh, selection/composition preservation, conflict UI, undo boundary, trash/delete, stale PDF invalidation, no recurring setup UI |
| CLI/MCP integration | Real subprocess + SDK client, read/apply/save/export/jobs, reconnect/status recovery, protocol-only stdout, bounded resources, real Codex workflows |
| Distribution | Installed release artifact, assets/licenses, first offline run, paths with spaces/Unicode, update/rollback, uninstall preserving documents |

Use layout/raster tolerances plus text/source comparisons. PDF byte hashes can differ due to metadata; do not confuse matching semantics/layout with byte identity. Any visual difference accepted as intentional needs a reviewed fixture update.

### Review checklist per milestone

- Data ownership and revision checks survive each transport and target mode.
- Success means the reported state is actually committed; cancelled or timed-out writes have recoverable outcomes.
- UI and agents share native semantics; no new Markdown persistence bridge or transient file objects leak into saved documents.
- Old website/desktop/browser integrations remain compatible during rollout.
- Dependencies stay behind runtime adapters; architecture and bundle baselines are not relaxed casually.
- Error/capability output is sufficient for an agent to correct its request without guessing.
- Tests exercise real failures, races, and rendering, not only snapshots of implementation details.

Run verification in repository order: typecheck → tests → build. Add package/API/native targets explicitly. Run the focused pipeline suite and its coverage requirements when changing/exporting serializers. Validate test inventory, architecture, and bundle budgets. Use at most two workers; capture pre-existing failures separately and do not misrepresent them as passing.

## 15. End-to-end acceptance scenarios

1. **Browser closed:** Codex creates a cloud report, edits tables/math/chart/diagram/publishing, renders PDF, views page images, revises, and returns a URL. User opens it in Helium with identical native content.
2. **Website already open and clean:** CLI/MCP modifies the document; page content, sidebar metadata, save baseline, and preview state reconcile automatically.
3. **User typing:** User and Codex edit overlapping content. Neither version is silently lost; both CLI and website provide a conflict/recovery path.
4. **Unsaved live content:** Explicit live mode reads and edits the selected editor through the existing save barrier; disconnect does not switch to a different target.
5. **Offline:** With networking disabled and browser closed, create/edit/import locally supported files, render all packaged content families, and view previews. Cloud-bound work reports offline/pending accurately.
6. **Import:** Codex imports a Word/PDF file, reads paginated review items across process restarts, commits selected content, adds assets, and opens the resulting website draft.
7. **Templates/history:** Save and apply a template, duplicate a document, restore a snapshot against a current revision, and verify draft-owned assets and fresh duplicate IDs.
8. **Failure/retry:** Interrupt a cloud save after commit but before acknowledgement; reconnect and recover the same receipt without a duplicate edit/import/charge.
9. **Local/cloud link:** Pull a website document, edit the portable file, then push. A concurrent remote edit produces a conflict; resolution preserves IDs/settings/assets.
10. **Authorization/distribution:** Revoked grants fail promptly; another account's IDs/assets remain inaccessible; a fresh installed binary works without a separately installed JS runtime or browser.

## 16. Rollout and compatibility

Deploy additive contracts/tables/endpoints first; keep existing routes and browser tools functioning. Add website reconciliation before encouraging cloud CLI writes to documents people keep open. Roll out internal CLI/MCP builds, then a named partial preview, then the full parity release after M9 gates pass.

Protocol/capability/schema versions are negotiated at startup. Compatible old clients retain supported behavior; incompatible clients get an update-required error without writing. Version render manifests and import reviews separately from native document V2. Reverting a client release must not discard documents or revoke unrelated grants.

Prefer existing D1/R2 services plus an indexed change feed. Defer hosted rendering farms, mandatory background agents, CRDT collaboration, and arbitrary user plugins until a measured requirement justifies them. A hosted Streamable HTTP MCP endpoint is a later deployment option over the same service; it does not replace the required local CLI/MCP integration.

Implementation starts with M0/M1. The first integrated demonstration should be **Codex edits a real cloud document with the browser closed, then the website opens that same document**, followed by the open-editor race tests. This proves unification before spending effort on a large installer or broad command catalog.
