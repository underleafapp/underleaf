# Underleaf interface parity and target boundaries

This inventory is frozen against the native V2 schemas, active Plate editor kits, CLI command handlers, MCP registrations, and export/import adapters in this checkout. The executable schemas returned by `capabilities` and `schemas get` are authoritative for argument details. A supported workflow does not imply lossless conversion to every output format.

## Interface contract

CLI and the standalone stdio MCP server use `UnderleafAgentRuntime`. Native mutations use `DocumentOperationService` and the same strict operation schemas used by the authoritative cloud API. Local writes compare file digests under an owned lock; cloud writes compare native revisions and server versions. Successful responses include committed identity and receipt information. Reading an import review, starting an AI turn, and starting a render job are explicitly different from committing a document.

| Workflow | Website behavior | CLI surface | MCP surface | Target and access boundary |
| --- | --- | --- | --- | --- |
| Discover schemas, limits, fonts, formats | Registered native editor/plugin and export capabilities | `capabilities`, `schemas get`, `fonts list`, `presets list`, `formats list` | Discovery tools and capability resource | Offline; reports the adapters actually wired |
| Find, create, rename, duplicate | Home/workspace and native document persistence | `documents list/get/create/rename/duplicate` | Document tools | Local project or explicitly selected cloud profile |
| Star, trash, restore, delete | Existing metadata and lifecycle actions | `documents star/trash/restore/delete` | Document lifecycle tools | Local metadata journal or owned cloud document; guarded mutations |
| Read native content | Plate's native V2 value | `document read` | `underleaf_document_read`, cloud document resource pages | Bounded content/range/ID reads; local/cloud; live adapter described below |
| Insert, replace, remove, reorder | Native Plate operations | `document apply` with atomic typed operations | `underleaf_document_apply` | Local/cloud; revision and operation ID required |
| Rich text and links | Text leaves, native marks, link elements | `setText`, `setTextMarks`, `wrapTextInLink`, `unwrapLink` in a batch | Same batch schema | Nested element IDs and validated leaf paths |
| Tables | Native rows, cells, headings, widths and styles | Cell-content, row/column operations and element properties | Same typed operations | Validated structure; merged-cell column edits rejected explicitly |
| Lists, indentation, toggles, columns | Active Plate list/layout semantics | Native subtrees and allowlisted element properties | Same native schemas/operations | Preserve recursive IDs and structural rules |
| Code, math, TOC, breaks, callouts, quotes, dates, footnotes | Registered native families | Native nodes and element properties | Schema discovery plus atomic batches | Canonical active families only; unsupported/inactive types rejected |
| Charts, Mermaid, drawings | Native source/data/settings and preview | Native nodes, asset tools, render jobs | Same nodes plus render/artifact tools | Private packaged Chromium for Mermaid; generated media and format diagnostics |
| Images and other media | Native media elements, captions and settings | `assets list/read/add/replace/remove`, native properties | Asset tools plus batches | Ownership and path checks; portable byte capture; external downloads validated |
| Publishing and variables | Existing publishing controls and variables | `publishing get/set`, `variables get/set`, `presets apply` | Publishing, variable and preset tools | Native schemas; preset application is a revision-aware commit |
| Personal and marketplace templates | Existing template library and publishing | `templates list/get/save/apply/delete/publish/upvote` | Template tools and bounded template resource | Cloud profile and relevant scopes; explicit publication; local target application supported |
| Import and review | Existing import pipeline and review selection | `import start/preview/read/commit` | Import job/review/commit tools and review resource | Local extraction; persistent source/principal/destination-bound reviews; explicit selected-item commit |
| PDF/DOCX/HTML import | Text, tables and supported embedded media | Same persistent review workflow | Same service | Isolated workers; bounded input; offline English OCR where needed |
| Images and text/native import | App-supported image/text/Markdown/native inputs | Same review workflow | Same service | PNG/JPEG/GIF/WebP/SVG/AVIF/TIFF/HEIC/HEIF/BMP normalized as required; native V2 remains persistence format |
| PDF and page previews | Typst WASM and PDF viewer | `render --format pdf/png` | Render jobs and bounded preview/artifact tools | Same serializer/font catalog; immutable capture and provenance; offline local compiler |
| Native and other exports | Existing native, Markdown, HTML, Typst, DOCX export | Native files plus `render --format markdown/html/typst/docx` | Render/artifact tools | DOCX keeps account entitlement/quota policy; reduced-format fidelity reported |
| Durable work | Website operation/AI status | `render --wait`, `jobs status/cancel/artifact` | Matching job tools, explicit wait, and artifact metadata resource | Process restart/reconnect support; cancellation and known commit outcome |
| History and guarded undo | Snapshots and conflict-aware recovery | `history list/get/snapshot/diff/restore`, `document diff/undo`, `operation receipt` | History, diff, undo and receipt tools | Restoration creates a new committed version; guard against later edits |
| Local/cloud handoff | Canonical website document identity | `open`, `sync status/pull/push/resolve` | Link and sync tools | Explicit linking/upload; local source digest and cloud revision are separate preconditions |
| Underleaf AI | Existing server chat/inline workflows | `ai run/get-turn/answer/resume/apply/status/steer/cancel`, `sessions list/get/export` | Matching AI/session tools | Explicit opt-in model calls; cloud scope and current entitlement; changes require a separate guarded apply |
| Account information | Existing plan and usage settings | `account overview` | Account tool/resource | `account:read`; sanitized plan/usage and management URLs; no payment/account administration |
| Authentication/connections | Normal account login plus device approval and revocable connection list | `auth login/complete/cancel/status/logout`, `profiles list/use`, `connect codex`, `doctor` | Auth/status tools; same profile runtime | OS credential store; rotating grants; one-time setup for cloud/Codex |

## Explicit live mode

The existing page WebMCP tools and loopback relay remain compatible. `connect codex --live` installs that explicit adapter alongside the standalone service. Live reads see the selected editor's unsaved value; standalone cloud reads see committed state. Disconnecting live mode never falls back to cloud or local state. Existing live tool names, bounded payloads, save barriers and guarded undo are retained; the full standalone native operation catalog belongs to local/cloud targets.

Browser page tools are enabled by default. No recurring permission panel or built-in skill catalogue is required. Account authorization and Codex's own approval settings continue to belong to those products.

## Conformance evidence

| Boundary | Executable evidence |
| --- | --- |
| Schema and atomic editing | `packages/document-core/src/{schema,operations,digest}.test.ts`; application operation/registry tests; existing site-tool tests |
| Local ownership, recovery, CAS | `packages/runtime-node/src/documents/*integration.test.ts`, `files/io.integration.test.ts`, `electron/saving-integrity.test.ts` |
| Cloud transactions/auth/receipts | `functions/api/integration/*`; real SQLite D1 adapter, R2 test port, actual Hono routing and additive migrations |
| Website reconciliation | Real Plate `remote-refresh.integration.test.ts`; feed/hook/save-barrier/concurrency tests; browser acceptance fixture |
| Rendering and imports | Actual native compiler/Chromium/PDF.js/codecs in runtime render/import integration tests; moved serializer pipeline coverage |
| Sync and AI restart/races | Real local HTTP/file sync fixtures; AI protocol/journal integration including lost responses and concurrent resumes |
| CLI and MCP | Real CLI subprocess tests; official MCP SDK in-memory and stdio tests; installed artifact smoke; actual Codex acceptance harness |
| Installation | Release checksum/file inventory; installer update/rollback/uninstall tests; installed Unicode/spaces prefix smoke |

The verification record lists measured results and remaining release gates. It must not be read as a claim that unrun platform artifacts, production deployment, public distribution, or a user pilot have passed.
