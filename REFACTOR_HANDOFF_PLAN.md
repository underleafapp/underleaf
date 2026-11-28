# Underleaf modernization and glue-code refactor handoff

## Purpose

This is an evidence-based implementation backlog for reducing glue code, modernizing boundaries, and making the repository easier to change safely. It covers production code under `src/`, `functions/`, and `electron/`; tests are included where their structure creates maintenance drag. It does not propose removing V2 validation, security checks, or deliberate compatibility behavior without first proving the old path is unused.

## Audit snapshot

- The TypeScript surface is roughly 125,700 lines including tests and 79,300 production lines.
- The largest production modules are `agent-chat.tsx` (1,586 lines), `home.tsx` (1,462), `table-node.tsx` (1,460), `agent/run-agent.ts` (1,260), and `agent/model.ts` (1,221).
- API handlers repeatedly declare local `Env` types and repeat CORS, authentication, rate-limit, JSON parsing, and error-response glue.
- `functions/api/[[route]].ts` is an explicit Pages-to-Hono compatibility adapter while individual modules still use Pages handler contracts.
- The interactive and static Plate kits are parallel hand-maintained registries that can drift.
- Cloud and Electron-local persistence, autosave, snapshotting, migrations, and concurrency queues meet in `storage.ts` and `use-document.ts`.
- UI primitives currently span Base UI, Radix, Ariakit, shadcn-derived wrappers, Lucide, and Phosphor; this creates adapter and styling overhead.
- Existing `audit-api.md` and `audit-legacy-cleanup.md` record important prior work. Their retained compatibility paths should be treated as explicit migration work, not deleted casually.

## Operating rules

1. Work in the waves below; do not parallelize changes that touch the same persistence, agent, or editor contracts.
2. Before extraction, add characterization tests around externally observable behavior. Move code without changing behavior, then simplify.
3. Keep the V2 persistence boundary strict: validate untrusted input, preserve unique node IDs, and never reintroduce Markdown as storage.
4. For every item, run the smallest focused tests first. At wave boundaries run `bun run typecheck`, `bun run test:run`, then `bun run build`.
5. For Typst/export changes also run `bun run test:pipeline`; use coverage mode when a serializer branch changes.
6. Land contract changes separately from mechanical moves. Record removals in `audit-legacy-cleanup.md`.

## Wave 1 — boundaries and shared contracts

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-001 | Shared Cloudflare environment types are duplicated across endpoint files. | Create `functions/api/types/environment.ts` with composable binding interfaces (`CoreEnv`, `AiEnv`, `PaymentsEnv`, etc.); replace file-local `Env` declarations incrementally. | No production endpoint declares a structurally duplicate `Env`; typecheck catches missing bindings. |
| RF-002 | API response shapes are assembled ad hoc. | Add typed `json`, `problem`, `unauthorized`, `rateLimited`, and `methodNotAllowed` response helpers with stable error codes; migrate one route family at a time. | Client-visible status/body/CORS behavior is characterized and shared helpers cover all JSON endpoints. |
| RF-003 | Request-body parsing and byte limits vary by endpoint. | Build a `parseJsonBody(request, schema, maxBytes)` boundary returning a discriminated result; replace direct `request.json()` and local casts. | Malformed, oversized, and schema-invalid requests consistently return 400/413. |
| RF-004 | IDs, cursors, and pagination limits are repeatedly normalized. | Add Zod schemas for draft/session/turn/upload IDs, bounded cursors, limit, and offset; use them at routing boundaries. | No route stringifies arbitrary objects or accepts unbounded pagination values. |
| RF-005 | Logger/session values travel through `Record<string, unknown>`. | Define a typed Hono variables/context contract and typed accessors for logger, trace ID, and lazy session promise. | Remove production `context.data as any` and equivalent logger/session casts. |
| RF-006 | Document contracts are imported across client and Worker through deep relative paths. | Establish `src/contracts/document/` as a runtime-neutral package area containing schemas/types only; forbid browser or Worker imports there. | Both runtimes import one canonical contract without environment-specific dependencies. |
| RF-007 | Agent protocol types and runtime validation are spread across `src/types/agent-protocol.ts`, client stream code, and server modules. | Co-locate event/request schemas in `src/contracts/agent/`; derive TypeScript types from Zod and expose exhaustive discriminated unions. | Client and server tests consume the same schemas; unknown event versions fail at one boundary. |
| RF-008 | Error normalization is domain-specific but inconsistent. | Define domain error classes/codes for document, agent, upload, export, and auth boundaries; translate to HTTP/UI only at the edge. | Internal layers no longer inspect arbitrary error messages to make decisions. |
| RF-009 | Configuration strings and limits are scattered. | Create typed config readers per runtime that validate environment variables once and export named policy constants separately from secrets. | Missing/invalid required production configuration fails clearly during startup/request initialization. |
| RF-010 | Architectural direction is implicit. | Add a short dependency-boundary document and automated import rules/check script: contracts → domain → adapters → UI/routes; Electron and Worker code may depend only on shared contracts. | CI rejects new reverse imports and the documented layers match actual paths. |

## Wave 2 — finish the Pages-to-Hono API migration

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-011 | `functions/api/[[route]].ts` adapts every legacy Pages handler to Hono. | Convert endpoints to native Hono handlers by route family, preserving tests and response contracts; delete `adapt`, `moduleHandler`, and `LegacyContext` only after the last conversion. | Route table has no compatibility adapter and all route-contract tests pass. |
| RF-012 | Route registration is a long manual import/mount list. | Split native routers into `auth`, `drafts`, `sessions`, `agent`, `templates`, `payments`, and `telemetry`, then mount them in a small root app. | Root entrypoint contains middleware and router composition only. |
| RF-013 | OPTIONS/CORS glue repeats across handlers. | Move preflight and credentialed-origin policy into Hono middleware; allow endpoint overrides only for documented download/update cases. | Individual API modules do not export boilerplate `onRequestOptions`. |
| RF-014 | Authentication is manually fetched and caught in routes. | Add `requireUser` and `optionalUser` middleware that populate typed context, including soft-delete rules. | Protected handlers cannot run without a typed user and no longer repeat `.catch(() => null)`. |
| RF-015 | Rate limiting is manually wired with inconsistent keys/buckets. | Define named policies and middleware (`agent`, `draftRead`, `draftWrite`, `auth`, etc.) that derive the key consistently and support Durable Object/D1 fallback internally. | Limits are configured centrally and route tests assert policy selection. |
| RF-016 | HTTP exception handling is distributed. | Add root `onError` and `notFound` handlers mapping domain errors to problem responses while preserving trace headers and logging once. | Expected failures are not double-logged and unhandled errors have a traceable stable envelope. |
| RF-017 | Method-not-allowed behavior is recreated by `mount`. | Register explicit methods in subrouters and install one 405 strategy with an `Allow` header based on route metadata. | Unsupported methods return one consistent response without per-route catchalls. |
| RF-018 | API tests construct many unsafe fake contexts. | Provide typed `createApiTestApp`, environment builders, D1/R2/KV fakes, and authenticated request helpers. | Route tests avoid routine `as any`/`as unknown as D1Database` setup casts. |
| RF-019 | API client URLs and payloads are hand-built in many frontend modules. | Create a small typed API client by domain, using shared schemas and `api-url.ts`; centralize credentials, trace/error decoding, and abort behavior. | Components/hooks do not call raw `/api/...` fetch for migrated domains. |
| RF-020 | The old Pages middleware may overlap Hono middleware. | Compare `_middleware.ts` and root Hono behavior, move the remaining unique behavior, then remove or reduce `_middleware.ts` to platform-only concerns. | Each request gets exactly one trace lifecycle and one completion log. |

## Wave 3 — agent runtime and chat state

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-021 | `agent/model.ts` mixes provider selection, message conversion, streaming, timeouts, and verification. | Split into provider-neutral interfaces plus `providers/openai.ts`, `providers/gemini.ts`, `model-selection.ts`, `timeouts.ts`, and `verification.ts`. | `model.ts` disappears or becomes a thin facade under 150 lines. |
| RF-022 | Provider code accepts and returns broad `any[]` messages/tools. | Define canonical `AgentMessage`, `ToolDefinition`, stream chunk, usage, and finish-reason types; make each provider adapter map at its boundary. | No production provider converter accepts `any[]`. |
| RF-023 | OpenAI Responses and Chat Completions paths duplicate streaming logic. | Extract a common OpenAI stream accumulator and tool-call assembler, leaving endpoint-specific event decoding in small adapters. | Shared cancellation, usage, malformed-event, and tool-call tests cover both transports. |
| RF-024 | Provider capability checks rely on model-name sets and scattered branches. | Introduce a capability registry keyed by provider/model pattern for reasoning, PDF, tool calling, and transport. | Adding a model is a registry change with table-driven tests. |
| RF-025 | Key rotation and fallback candidate assembly live beside transport code. | Extract a `ModelCandidatePolicy` service that returns ordered candidates and records retry eligibility without knowing stream internals. | Candidate ordering and exhaustion are unit-tested independently. |
| RF-026 | `run-agent.ts` is a 1,260-line procedural worker. | Model the turn as explicit phases: load, reconcile, plan, stream, execute tools, verify, persist, finalize; implement a typed state machine/reducer. | Illegal phase transitions are impossible or rejected; restart tests cover every durable phase. |
| RF-027 | Durable R2 snapshot/provider-context reads and writes sit in the worker. | Move them to `agent/repositories/turn-artifacts.ts` with validated envelopes and key construction. | Worker orchestration has no direct R2 key strings or JSON parsing. |
| RF-028 | Steering polling, cancellation, and pending-steer application are interleaved with provider loops. | Create a `TurnControl` abstraction exposing abort signal and ordered steering events; give it one polling lifecycle. | Provider loops consume one control interface; cancellation latency has a focused test. |
| RF-029 | Tool execution and staged document mutation are coupled. | Separate tool validation, authorization, pure document operation generation, and persistence; apply operations through the canonical document transaction API. | Tool tests run without Worker storage and invalid operations never reach persistence. |
| RF-030 | Agent snapshot digest/reconciliation logic is repeated client-side and server-side. | Move canonical snapshot normalization and digest calculation into shared contracts; expose `normalizeAndDigestSnapshot`. | Agent chat, sidebar, worker, and conflict code produce the same digest fixtures. |
| RF-031 | `agent/index.ts` repeats initial/continuation request paths and uses casts into document types. | Parse one discriminated request schema, then route both variants into a shared command object and service. | Duplicate document/session construction blocks are removed and production `as any` casts disappear. |
| RF-032 | `agent/turns.ts`, `session.ts`, `queue.ts`, and `steering.ts` embed SQL row conversion. | Create repositories with typed row schemas and domain mappers; keep transactions and CAS operations within repositories. | Services operate on domain objects, not snake_case D1 rows. |
| RF-033 | SSE framing, event validation, writer timeouts, and close behavior are spread across stream and worker code. | Create an `AgentEventStream` port with `emit`, `heartbeat`, `close`, and backpressure timeout; serialize only validated protocol events. | Every terminal path closes once and stream failure behavior is deterministic. |
| RF-034 | `agent-chat.tsx` combines transport, retries, reconciliation, commands, and rendering. | Extract `useAgentConversation`, `useAgentStream`, `useSnapshotReconciliation`, and pure message-list/toolbar components. | Container is under 300 lines; hook tests cover retry/cancel/reconnect independently of DOM rendering. |
| RF-035 | `use-agent-queue.ts`, `agent-controller.ts`, and queue tray share overlapping queue/control state. | Introduce one agent session store with selectors and commands; keep server synchronization in one hook and make tray/controller presentational consumers. | One source owns queue ordering, active turn, steering, follow-up mode, and optimistic rollback. |

## Wave 4 — document lifecycle, persistence, and concurrency

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-036 | `use-document.ts` owns identity, hydration, metadata, saves, snapshots, and lifecycle effects. | Split pure document reducer/state from `useDocumentLoader`, `useDocumentPersistence`, `useDocumentSnapshots`, and page-lifecycle integration. | Main hook composes focused hooks and exposes the same public result contract. |
| RF-037 | Autosave scheduling is implicit across effects and timers. | Implement a tested autosave state machine with dirty revision, in-flight revision, retry/backoff, conflict, offline, and flush states. | Fake-timer tests cover edits during save, unload flush, failure recovery, and conflict. |
| RF-038 | Cloud and local persistence branches coexist in `storage.ts`. | Define `DocumentRepository` and separate `CloudDocumentRepository` and `ElectronFileDocumentRepository` adapters. | Callers select a repository once; storage operations contain no repeated local/cloud branching. |
| RF-039 | Per-document promise-tail maps implement hidden serialization. | Encapsulate keyed serialization in a reusable `KeyedOperationQueue` with cleanup, cancellation semantics, and diagnostics. | Maps cannot retain settled keys and concurrent ordering has dedicated tests. |
| RF-040 | Local document creation, filenames, and collision logic are coupled to serialization. | Move path policy into an Electron document-path service and keep file I/O behind the desktop bridge. | Filename rules are pure-tested; renderer does not reason about platform paths. |
| RF-041 | Local and cloud snapshot stores share a large module but different guarantees. | Define a `SnapshotRepository` contract and distinct implementations; move envelope decoding into shared schema validation. | Snapshot consumers are backend-agnostic and retention policy is explicit per backend. |
| RF-042 | Migration is invoked from several UI/server call sites. | Make repository load the single migration/validation boundary and return a canonical document or typed unsupported result. | Components never call `migrateDocumentContent` directly. |
| RF-043 | Schema validation mixes structural walking and product-node rules. | Extract iterative tree-bound validation, identity validation, and node-specific schemas; compose them into the persistence schema. | Each validator has focused adversarial tests and error paths remain stable. |
| RF-044 | Canonical element vocabulary can drift from plugin and serializer registries. | Build one node definition registry containing type, schema, interactive plugin, static plugin, exporter support, and agent capability metadata. | A contract test fails when any canonical node lacks required registrations. |
| RF-045 | Document equality uses whole-object comparison logic near hooks. | Define persisted-field projection and revision/digest semantics centrally; use structural sharing/selectors for metadata updates. | Dirty detection ignores transient editor state and avoids unnecessary full serialization. |
| RF-046 | Conflict resolution spans storage, hook, dialog, and agent snapshot code. | Create a `DocumentConflict` domain object and resolution commands (`reload`, `fork`, `overwrite-if-current`) with repository-level CAS. | All conflict entrypoints use the same semantics and telemetry. |
| RF-047 | Repository metadata mapping and preview derivation are spread across client/server helpers. | Define shared `DraftMeta` schema and pure mapper; centralize node count, preview text, dates, and version fields. | List, trash, sidebar, and save responses agree on one metadata contract. |

## Wave 5 — Plate editor and node system

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-048 | Interactive and static kits are parallel manual lists. | Generate both arrays from the node/plugin definition registry, with explicit interactive-only behaviors and shared ordering constraints. | No “must mirror” comment is needed; parity is enforced by construction. |
| RF-049 | Plugin files repeat base/interactive pair scaffolding. | Adopt a `defineEditorFeature` helper returning base plugins, UI plugins, serializers, and capabilities; migrate one feature at a time. | Adding a node does not require editing multiple central arrays. |
| RF-050 | `node-registry.ts` and canonical schema responsibilities overlap. | Make registry definitions the source of node metadata while persistence schemas remain runtime-neutral generated/composed exports. | Alias, node type, icon, label, and schema mappings have one owner. |
| RF-051 | Editor transformations are split between `src/components/editor/transforms.ts`, agent transforms, and direct `editor.tf` calls. | Introduce typed document commands for insert, replace, delete, wrap, table, and selection operations. | Agent, command menu, and inline AI use the same commands and invariant checks. |
| RF-052 | `table-node.tsx` combines resize controller, selection toolbars, menus, drag/drop, and cell rendering. | Extract table resize hook/context, selection toolbar, border/color menus, row DnD, and cell presentation modules. | No extracted module imports the top-level table component; behavior tests remain focused. |
| RF-053 | Table constants and size calculations are UI-private despite affecting persistence. | Define pure table layout policy utilities with typed units and thresholds. | Resize math is DOM-independent and covered by property/table tests. |
| RF-054 | `font-color-toolbar-button.tsx` and large icon files mix data and UI. | Move palettes, color normalization, and icon definitions into data modules; lazy-load rarely used icon/picker panels. | Toolbar component focuses on editor command/state and bundle report shows separation. |
| RF-055 | Static and interactive node components duplicate presentation markup. | Extract shared node presentation primitives and pass interaction slots/handlers from live wrappers. | Snapshot tests show static/live visual parity without importing editor runtime into exports. |
| RF-056 | Media node variants repeat caption, preview, URL, and upload behavior. | Build a media node shell plus typed adapters for image/video/audio/file/embed; centralize safe URL and caption logic. | Variant files contain only format-specific rendering and commands. |
| RF-057 | Slash, insert toolbar, block menu, and command menu maintain overlapping action definitions. | Make `action-registry.ts` the single searchable command catalog with context predicates and render metadata. | Every insertion/transformation action has one ID, shortcut, label, and execution command. |
| RF-058 | Node IDs are fixed at several mutation boundaries defensively. | Centralize ID allocation/repair in document command normalization and assert IDs after every transaction in development/tests. | UI and agent call sites stop assigning or repairing IDs ad hoc. |

## Wave 6 — import, export, Typst, and media

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-059 | Typst node serialization is an 810-line renderer switch/registry. | Create renderer modules by domain (text blocks, tables, media, charts, layout, lists) registered through the node definition registry. | Each renderer has its own fixtures and the central dispatcher is under 100 lines. |
| RF-060 | Serializer helpers accept loosely typed `TElement` fields. | Define node-specific narrowed types/schemas at renderer boundaries and return structured render results with diagnostics. | Remove renderer-level `any` and unsafe property probing for owned nodes. |
| RF-061 | Typst escaping, safe lengths/colors/paths, and fallbacks are scattered. | Create a `TypstWriter`/value-encoder API for text, strings, colors, dimensions, paths, and scoped blocks. | Renderers do not concatenate unescaped user data directly. |
| RF-062 | List clustering/numbering is embedded in node serialization. | Extract a pure list-run intermediate representation and renderer, preserving nested-style behavior with focused fixtures. | List logic can be tested without a full document context. |
| RF-063 | Chart rendering embeds default colors and Typst syntax together. | Normalize charts into a validated chart model, then render it; share normalization with editor preview and inline AI. | Editor and PDF use identical labels, values, and color fallback rules. |
| RF-064 | Media resolution, Mermaid SVG/PNG fallback, fetching, and caching share `media.ts`. | Split media discovery, safe fetch, Mermaid rendering, rasterization, cache, and Typst asset naming behind a `MediaResolver`. | Compiler sees resolved assets only; each fallback is independently testable. |
| RF-065 | Typst compiler lifecycle spans `typst.ts`, worker client, worker, and preview components. | Define a compiler client contract with explicit warm, compile, cancel, dispose, version, and health states. | Worker and direct/test compilers conform to one contract; stale responses are ignored by request ID. |
| RF-066 | Worker RPC is hand-rolled. | Replace implicit message shapes with shared Zod-validated request/response envelopes and exhaustive correlation/error handling. | Unknown messages cannot mutate client state; termination rejects all pending requests. |
| RF-067 | `export-dialog.tsx` combines format UI, serialization, download, progress, and desktop save behavior. | Create an export job service and per-format adapters; leave the dialog as job configuration/progress UI. | All formats share cancellation/error/progress semantics and can be invoked without React. |
| RF-068 | DOCX client/server responsibilities and static renderer glue are unclear. | Define one DOCX export contract, isolate server-only conversion, and reuse canonical static presentation where supported. | Tests document which features are native, approximated, or linked fallbacks. |
| RF-069 | Markdown/HTML import/export create static editors internally. | Introduce an `EditorCodecContext` factory shared by codecs, with explicit plugin version and normalization stage. | Codecs no longer construct subtly different editor configurations. |
| RF-070 | PDF/DOCX import pipelines expose procedural multi-stage modules to UI dialogs. | Define an `ImportPipeline` with detect, extract, classify, review model, and commit stages; adapters emit progress and typed warnings. | Both dialogs consume the same pipeline result model and commit through document commands. |

## Wave 7 — frontend composition and feature state

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-071 | `document-editor-page.tsx` coordinates too many lazy panels and state domains. | Create a `DocumentWorkspaceProvider` with narrow selectors; extract layout, panel routing, commands, and editor canvas into feature folders. | Page becomes route-level composition and does not pass long prop chains. |
| RF-072 | Editor commands are wired through a component that knows desktop menus. | Move command registration into a platform-neutral command bus; adapt keyboard, menus, and command palette as inputs. | The same command IDs drive web shortcuts and Electron menu actions. |
| RF-073 | `home.tsx` mixes queries, sorting, import, drag/drop, templates, folders, and view rendering. | Split `documents`, `templates`, `folders`, and `imports` feature modules; make route own only URL/search state and composition. | Route file is under 250 lines and domain hooks are independently tested. |
| RF-074 | Draft sorting/filtering is local UI logic. | Implement pure selectors driven by a typed search-state schema; memoize on normalized metadata. | Sort/filter behavior has table tests and can be reused by sidebar/trash. |
| RF-075 | Home import accepts many formats and branches inline. | Route files through the shared import registry keyed by detected content/extension, not nested conditionals. | Adding a format changes one registry and one adapter. |
| RF-076 | `app-sidebar.tsx` owns navigation, resize, document data, folders, trash, templates, and account UI. | Split shell, document tree, project controls, account footer, and resizer; source data from feature stores/selectors. | Sidebar shell renders from a compact view model. |
| RF-077 | Sidebar storage supports scoped/unscoped state with compatibility behavior. | Wrap storage versions in a typed repository with explicit anonymous/account scopes and a one-time migration marker. | No consumer constructs localStorage keys or interprets legacy payloads. |
| RF-078 | `settings.tsx` contains reusable primitives and four large domains. | Move account, privacy, AI usage, and billing into feature sections; reuse standard field/card/switch primitives. | Route handles section navigation only and each section owns its queries/mutations. |
| RF-079 | `chat-input.tsx` mixes text composition, speech, files, uploads, keyboard policy, and attachment UI. | Extract composer reducer, speech adapter, attachment queue, upload hook, and presentational controls. | Submission is a single validated command and pending uploads cannot race it. |
| RF-080 | Speech recognition contains browser API adaptation and UI-facing state together. | Define a `SpeechRecognizer` port and browser implementation; model transcript/error lifecycle as a reducer. | Unsupported browsers use a null adapter and tests do not mock globals deeply. |
| RF-081 | `inline-ai.tsx` owns requests, normalization, validation, retries, previews, and node editing. | Create an inline-AI service plus per-context proposal adapters; UI consumes a typed proposal state machine. | Mermaid/table/chart/text paths share lifecycle but retain context-specific validation. |
| RF-082 | PDF viewer mixes rendering, zoom bridge, navigation, and canvas lifecycle. | Extract document loader, page renderer, zoom controller, and navigation controls with stable request IDs. | Zoom/navigation reducers are pure-tested and canvas cleanup is deterministic. |
| RF-083 | Document diff computes, navigates, and renders in one component. | Separate diff domain model/selector from block renderers and navigation state; virtualize or incrementally render large diffs. | Diff calculation is reusable and large-document benchmark stays within a recorded budget. |
| RF-084 | Blocks nav and TOC minimap duplicate heading ID normalization and active tracking. | Build one document-outline service producing stable entries and selection/scroll commands. | Both surfaces render the same outline and legacy fallback is isolated at ingestion. |
| RF-085 | Many components call browser storage/window APIs directly. | Add small injected ports/hooks for storage, online state, clipboard, downloads, and page lifecycle; keep SSR/test-safe defaults. | Feature components can render in tests without patching unrelated globals. |

## Wave 8 — Electron boundary

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-086 | `commands.ts` combines filesystem, dialogs, terminal, theme, menus, notifications, runner, and updater. | Split command handlers by capability and retain a small typed dispatcher/registry. | No command module exceeds a single capability and whitelist is derived from registry keys. |
| RF-087 | IPC command arguments are generic records and normalized per handler. | Define a schema and result type for every IPC command; validate in preload/main and generate typed renderer `invoke`. | Invalid arguments fail before capability code and renderer calls are autocomplete-safe. |
| RF-088 | `preload.ts`, renderer bridge, IPC, and command set can drift. | Generate bridge methods/event subscriptions from the shared IPC contract; contract-test exposed methods and allowed channels. | Adding a command requires one contract entry, not changes in four lists. |
| RF-089 | `main.ts` is still 658 lines despite extracted modules. | Extract window factory/lifecycle, updater wiring, protocol registration, theme, menus, tray, and OAuth callback coordination. | Main is a thin bootstrap with explicit cleanup order. |
| RF-090 | Filesystem authorization and operations share a broad command context. | Create a capability-scoped file service whose authorized roots/tokens are explicit and short-lived. | File methods cannot receive unrelated updater/terminal ports and traversal tests remain intact. |
| RF-091 | Terminal commands expose global session semantics. | Introduce a terminal session manager keyed by window/document with lifecycle ownership and bounded buffers. | Closing a window/document disposes its PTY and listeners exactly once. |
| RF-092 | Code runner workspace/timeout/cleanup logic sits in command dispatch. | Move it behind a `CodeRunService` using typed run IDs, sandbox policy, cancellation, and output events. | Concurrent runs and cleanup are deterministic and command handlers delegate only. |
| RF-093 | Native menu IDs are separately pinned against renderer handlers. | Source menu entries and action metadata from the platform-neutral command catalog; Electron adds only native accelerators/roles. | Menu parity follows from shared types, with one snapshot contract test. |
| RF-094 | Desktop URL, navigation, OAuth, and open-file flows coordinate through multiple modules. | Create a single deep-link router that parses typed intents and queues them until the target window is ready. | Cold/warm start tests cover file, auth, and navigation intents without duplicate parsing. |
| RF-095 | Desktop CORS patching is a runtime workaround. | Document the exact Electron/platform constraint, isolate header mutation in a session policy module, and add a removal gate tied to upstream/version validation. | Patch has narrow URL/origin scope, telemetry, and a test proving unrelated traffic is untouched. |

## Wave 9 — UI system and dependency consolidation

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-096 | Base UI, Radix, Ariakit, and duplicate Plate UI wrappers create inconsistent primitives. | Inventory actual primitive capabilities, choose one default foundation, and migrate leaf primitives first while retaining accessibility tests. | Each primitive category has one production implementation unless an exception is documented. |
| RF-097 | `src/components/ui` and `src/components/ui/plate` duplicate controls. | Replace Plate-local wrappers with shared primitives plus editor-specific adapters/props. | Duplicate button/input/popover/tooltip implementations are removed. |
| RF-098 | Lucide and Phosphor are both widely used despite the Phosphor convention. | Create semantic icon aliases, migrate product UI to Phosphor, and isolate unavoidable third-party/icon-data usage. | New components import semantic icons; direct Lucide usage is eliminated or allowlisted. |
| RF-099 | Large `table-icons.tsx` inflates ownership and possibly bundles. | Convert repeated SVGs to optimized assets or small lazy icon modules; import only icons used by each menu. | Bundle analysis shows icons tree-shake and visual snapshots remain stable. |
| RF-100 | One-off animation components duplicate motion/reduced-motion handling. | Add shared motion tokens/hooks and consolidate shimmer, flip, marquee, gradient, and spotlight accessibility behavior. | All animations honor reduced motion and use shared duration/easing tokens. |
| RF-101 | Tailwind class strings encode repeated layout/state patterns. | Promote recurring editor panel, toolbar, card, and state variants into CVA recipes or primitives; keep `cn()` at composition points. | Repeated class clusters shrink and state styling has visual/component tests. |
| RF-102 | Landing and legal content are embedded in large JSX trees. | Move structured copy/data to typed content modules and render through section primitives; keep route metadata near routes. | Content edits do not require changing layout logic and dead showcase components are identifiable. |
| RF-103 | Lazy import declarations and Suspense fallbacks are repeated. | Introduce feature-level lazy boundaries with named loading/error components and prefetch hooks for likely panels. | Loading behavior is consistent and route/panel chunks have measured budgets. |

## Wave 10 — data, auth, payments, and storage services

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-104 | D1 SQL and row mapping repeat across endpoints. | Create small domain repositories with named queries, typed row parsers, and transaction methods; do not build a generic ORM layer. | Handlers/services contain no raw SQL for migrated domains. |
| RF-105 | R2 write-then-D1-pointer cleanup logic is repeated for drafts/uploads/admin tools. | Implement a tested compensating-write helper that tracks uncommitted objects and deletes on CAS loss/error. | All immutable-object pointer workflows use one cleanup protocol. |
| RF-106 | Auth cookie/session parsing and context caching have two access paths. | Consolidate into an `AuthService` with request-local memoization and explicit required/optional methods. | `getSessionUser`/`getContextSessionUser` duplication is removed without changing cookie security. |
| RF-107 | OAuth callback combines state, provider exchange, user upsert, cookies, desktop code, and redirects. | Split state store, Google client, user identity service, web session issuer, and desktop authorization-code issuer. | Callback orchestrates typed results and replay/failure tests target individual services. |
| RF-108 | Payment endpoints independently choose environment/base URL and call provider APIs. | Add a typed Dodo client configured once, with checkout, portal, cancel, and webhook verification methods. | `test`/`test_mode` compatibility is isolated in config normalization and then removable by migration. |
| RF-109 | `webhook-utils.ts` combines parsing, ordering, entitlement, and SQL transaction behavior. | Separate verified event decoding, lifecycle reducer, ordering policy, and repository transaction. | Same-time ordering and multi-subscription entitlement are pure table-driven tests. |
| RF-110 | Usage budgets, subscription status, and frontend usage history expose related but separate models. | Define a shared entitlement/usage read model and server service; keep billing provider details private. | UI consumes one stable plan/usage contract across settings and rate-limit dialogs. |
| RF-111 | Upload/OCR/media endpoints repeat content-type, size, authentication, and R2 metadata rules. | Create an upload domain service with safe MIME detection, ownership, dedupe, object metadata, and signed/read policies. | Active content is consistently downgraded and OCR/agent media use the same validated asset descriptor. |
| RF-112 | Admin repair endpoints contain one-off iteration/cursor/lease patterns. | Build an admin job runner abstraction with bounded cursors, dry-run, checkpoints, metrics, and idempotent item handlers. | Reindex, migration, and cleanup expose consistent progress and safe resume behavior. |

## Wave 11 — tests, build, and maintainability controls

| ID | Target / reason | How | Acceptance |
|---|---|---|---|
| RF-113 | Test fixtures rely heavily on `as any` and incomplete infrastructure mocks. | Add typed builders for documents/nodes/users, Cloudflare env/context, provider streams, Electron ports, and editor instances. | Production-like defaults reduce casts while tests override only relevant fields. |
| RF-114 | Several test files exceed 500–1,300 lines. | Split by behavior/domain while sharing local harnesses, not mutable global mocks; name suites after contracts. | Failures point to one subsystem and test files stay reviewable. |
| RF-115 | Fragile/adversarial tests are inconsistently named and selected. | Define test tiers and Vitest projects/tags for unit, contract, adversarial, pipeline, Electron, and integration. | CI commands clearly state which tier ran and no important suite is accidentally omitted. |
| RF-116 | Coverage focuses strongly on the export pipeline but not other critical state machines. | Add branch thresholds for document autosave/conflict, agent turn transitions, payment lifecycle, auth exchange, and Electron IPC contracts. | Critical-domain thresholds are explicit without imposing a blanket vanity target. |
| RF-117 | Architectural size/coupling regressions have no guardrail. | Add a lightweight repository check for production module size, import cycles, forbidden layer imports, and duplicate package families; baseline current exceptions. | New violations fail CI and the exception list shrinks per wave. |
| RF-118 | Bundle budget runs separately and dependency duplication is not surfaced. | Extend the budget script to report route/editor/Typst/vendor chunks and duplicate UI/icon libraries; save a machine-readable baseline. | Every dependency-consolidation PR shows before/after chunk impact. |
| RF-119 | `postinstall` patches `drawesome`, creating hidden upgrade glue. | Document the patched defect, pin its checksum/version, add a behavior test, and replace with upstream fix/fork/local adapter when feasible. | Install fails loudly on patch drift; eventual removal has a tracked upstream condition. |
| RF-120 | Refactor completion can drift from the living product documents. | Add a modernization checklist to PR templates and update `AGENTS.md`, `PRD.md`, `FEATURES.md`, and audit notes only when contracts or capabilities actually change. | Each landed wave records removed glue, migrations left, verification commands, and follow-ups. |

## Recommended sequencing and ownership

| Phase | Items | Suggested owner shape | Exit gate |
|---|---|---|---|
| 0. Baseline | RF-010, RF-113, RF-115, RF-117, RF-118 | Tooling owner | Existing behavior and exceptions are measurable. |
| 1. Contracts/API | RF-001–020 | One API owner plus reviewers from auth/payments | Hono-native path exists; shared schemas and test harness are stable. |
| 2. Documents/editor | RF-036–058 | One persistence owner and one editor owner, serialized at schema/registry changes | Autosave/repository contracts and node registry are canonical. |
| 3. Agent | RF-021–035 | One runtime owner and one client owner, serialized at protocol changes | Provider adapters and durable turn state machine are stable. |
| 4. Import/export | RF-059–070 | Pipeline owner | Pipeline suite passes at required coverage and artifacts visually match. |
| 5. UI/desktop | RF-071–103 | Feature owners by surface | Commands, IPC, feature stores, and primitive choices are consolidated. |
| 6. Data hardening | RF-104–112 | Backend/data owner | Repository and compensation patterns cover every durable write. |
| 7. Closeout | RF-114, RF-116, RF-119, RF-120 | Tooling/release owner | Full verification passes and retired compatibility is documented/removed. |

## Per-item handoff template

Use this in each implementation issue or PR:

1. **Scope:** one RF item, named files, and explicitly excluded neighboring work.
2. **Characterization:** tests or traces that pin current external behavior before code movement.
3. **Contract:** types/schemas/interfaces introduced or changed; note persistence/protocol compatibility.
4. **Migration:** incremental call sites, feature flag or dual path if required, and deletion condition for old glue.
5. **Verification:** focused test command, typecheck, relevant pipeline/Electron suite, build, and any manual/visual check.
6. **Evidence:** before/after line count, cast count, dependency edge, bundle size, or duplicated path removed.
7. **Rollback:** commit/flag boundary and any data or protocol implications.

## Definition of program completion

- Pages compatibility handlers are gone; Hono routing and middleware are native and typed.
- Agent provider, turn orchestration, durable storage, and client conversation state are separate modules with explicit contracts.
- Document storage backends and autosave/conflict behavior are state-machine driven and independently tested.
- One node registry drives schemas, plugins, commands, and exporter coverage without weakening V2 validation.
- Routes and major components compose feature modules instead of owning transport, storage, and domain workflows.
- Electron IPC is schema-driven end to end and `main.ts`/`commands.ts` are bootstrap/dispatch layers.
- UI primitive/icon families are intentionally consolidated and measured in the bundle.
- Critical tests use typed fixtures, architecture checks prevent regression, and all retained compatibility has an owner and removal gate.
