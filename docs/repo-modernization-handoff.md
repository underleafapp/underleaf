# Repository modernization handoff

## Audit snapshot

This is a deletion-first refactor plan. It assumes old persisted documents, old API clients, old desktop bundles, and historical deep links do not need to keep working. Preserve product capabilities, not their current implementation boundaries.

The read-only audit found 745 production modules and roughly 142k lines across src, functions, and electron. src/components has 298 production modules while src/features has 48. The architecture check passes but reports a mixed primitive stack (Ariakit, Base UI, Radix, shadcn) and two icon libraries. It identifies 25 baseline cleanup candidates, including the largest agent, editor, export, document, and Electron modules. There are 1,035 any/as-any/TypeScript-suppression occurrences.

The current checkout includes in-progress modifications in the agent stack: functions/api/agent, src/components/agent-*, src/features/agent-runtime, and src/contracts/agent/protocol.ts. Do not start overlapping agent moves until that work is landed, isolated, or deliberately discarded.

## Intended end state

    packages/contracts       Zod wire/domain contracts; no React, Plate, CF, Electron
    packages/document-core   schema, commands, digest, codec-neutral document IR
    apps/web                 routes, feature UI, React Query, browser adapters
    apps/api                 Hono routes, use cases, D1/R2/provider adapters
    apps/desktop             Electron composition and native adapters
    packages/ui              one primitive system and product design tokens

Use Bun workspaces only if physical packages help enforce these boundaries. The important rule is directional imports: contracts/core cannot depend on a runtime; UI calls use cases through a typed client; Cloudflare and Electron are adapters, never sources of domain truth.

## Execution rules

- One owner per item; do not combine more than two items in a PR unless one is strictly mechanical fallout.
- Delete a facade with its final caller. Do not add new V2 names, re-export facades, or parallel paths.
- Make destructive API/data cuts explicit in release notes. Prefer a clean schema/endpoint cut to another condition.
- Retain seam tests; remove tests that only validate intentionally removed compatibility.
- After shared-contract changes run: bun run typecheck, bun run test:run, bun run check:architecture, bun run build.

## Work items

### Foundation and contracts

1. **Land or isolate the active agent refactor.**
   - Scope: all currently dirty agent files.
   - How: put it in its own commit/branch, run focused tests, and record its exact ownership; do not reformat or move around it.
   - Done: the working tree is clean, or the WIP has an owner and is excluded from concurrent PRs.

2. **Create runtime-neutral contracts and document-core packages.**
   - Scope: src/contracts, editor document schema/commands/diff, and server imports such as functions/api/utils/document-validation.ts.
   - How: extract pure Zod schemas, canonical types, digest, validation, commands, and diff into packages/contracts and packages/document-core. Enforce forbidden imports.
   - Done: neither package imports React, Plate runtime, browser globals, Cloudflare types, Electron, or src.

3. **Remove legacy document migration and compatibility behavior.**
   - Scope: editor/document/migration.ts, legacy fonts/callout/platform/sidebar normalization, migration admin endpoints, legacy tests, help text.
   - How: accept only one canonical schema and node/property vocabulary. Delete rewrite-on-read, alias normalization, migration backups, legacy states, and migration-only tests. Return one invalid-document error for noncanonical data.
   - Done: runtime searches for legacy and migrateDocument have no hits outside database migration history.

4. **Delete compatibility import surfaces and re-export facades.**
   - Scope: src/types/agent-protocol.ts, editor/document/schema.ts, agent/model.ts, agent/stream.ts, payments/webhook-utils.ts, electron/ipc-contract.ts, electron/runner.ts, ui/plate wrappers.
   - How: update callers to direct owning imports, then remove each facade.
   - Done: no production module exists solely to re-export another module.

5. **Adopt canonical identities and error vocabulary.**
   - Scope: draft/session/turn IDs and errors scattered across document, agent, API, and UI layers.
   - How: define branded IDs and a discriminated AppError in contracts. Map HTTP, DB, provider, and filesystem errors once in adapters.
   - Done: core/UI decisions use typed error kinds and do not inspect Response/status/provider exceptions.

6. **Replace raw fetch with one typed API contract/client.**
   - Scope: raw fetch calls in agent runtime/queue, sessions, settings, marketplace, OCR, telemetry, uploads, and document APIs.
   - How: declare Zod request/response schemas alongside Hono routes and use a Hono typed client or Zod contract client. Centralize auth, JSON parsing, trace IDs, aborts, retry, and error mapping.
   - Done: feature modules contain no fetch(getApiUrl(...)) or endpoint response casts.

### Cloud API and data

7. **Finish native Hono routing and delete Pages adapters.**
   - Scope: functions/api/[[route]].ts, _middleware.ts, routes/route.ts, route-family modules, endpoint onRequest exports.
   - How: rewrite each endpoint as native Hono handlers backed by use cases. Delete honoHandler, route registration metadata, direct Pages exports, and catch-all rollback plumbing.
   - Done: one API entrypoint remains, with native 404/405 behavior and no PagesFunction outside the Cloudflare entry adapter.

8. **Make RequestContext an explicit dependency.**
   - Scope: auth, logger, CORS, trace, D1, request utilities, middleware, and handlers.
   - How: construct a typed RequestContext in middleware containing principal, services, logger, trace, clock, and waitUntil. Pass it to use cases.
   - Done: use cases can be unit tested with a plain context and cannot reach request headers/bindings indirectly.

9. **Introduce repositories for domain aggregates.**
   - Scope: SQL/R2 in drafts, sessions, agent repositories, payments, and raw SQL in run-agent/turns.
   - How: define repositories for Draft, AgentSession/Turn, Queue, Subscription, and Upload. Move row mapping/R2 key construction to adapters; keep transaction policy in use cases.
   - Done: routes and workers do not call env.DB.prepare or construct R2 keys.

10. **Make D1 migrations a typed single source of truth.**
    - Scope: schema.sql, migrations, row mappers, schema contract tests.
    - How: adopt a D1-compatible typed SQL layer such as Kysely or Drizzle, generate database types in CI, and keep migrations append-only.
    - Done: column changes fail compilation and repository tests use the production schema definitions.

11. **Replace API request/response helpers with route schemas.**
    - Scope: request-schemas.ts, request.ts, limits.ts, response.ts, and route-local JSON parsing.
    - How: use Hono validation middleware with shared Zod schemas for params/query/headers/body/response. Keep one app-boundary error serializer.
    - Done: malformed input cannot reach a use case and every JSON result has a declared schema.

12. **Replace webhook fragments with a payment-provider adapter.**
    - Scope: payments/webhook-*.ts, dodo-client.ts, webhook-utils.ts.
    - How: define BillingProvider and SubscriptionService. Keep signature decoding in the Dodo adapter and event idempotency in a repository.
    - Done: payment routes only know provider port and subscription state, not Dodo payload shape or SQL.

### Documents, editor, import, export

13. **Collapse cloud/Electron document storage into capabilities.**
    - Scope: document storage/repository wrappers, cloud/Electron repositories, snapshots, paths.
    - How: compose DocumentRepository once from ObjectStore, MetadataIndex, and optional NativeFileSystem. If semantics differ, expose a separate LocalWorkspaceRepository. Delete global singleton selection and V2 wrappers.
    - Done: consumers receive a repository through dependency injection and do not check isDesktop to select storage.

14. **Make autosave/conflict handling one explicit state machine.**
    - Scope: use-document-persistence.ts, autosave-state-machine.ts, operation queue, document store, conflict UI, agent commit lock.
    - How: use one actor/state machine, optionally XState, owning debounce, revision, network state, save-in-flight, conflict, and agent mutation. React only renders/selects state.
    - Done: manual save, page-hide, agent, and autosave cannot each mutate save state independently.

15. **Turn node and feature registries into one descriptor per feature.**
    - Scope: node-definition-registry.ts, node-registry.ts, editor-feature-registry.ts, interactive/static registries, action registry.
    - How: feature descriptors own persisted schema, plugins, toolbar metadata, commands, and codecs. Generate registrations from descriptors; retain only an ordered startup list.
    - Done: a new node needs one descriptor change, not three registries and renderer switches.

16. **Co-locate Plate integration and eliminate paired base-kit/kit duplication.**
    - Scope: components/editor/plugins/*-base-kit.tsx and *-kit.tsx, plus ui/*-node(-static).tsx pairs.
    - How: use feature-local plate modules exporting interactive/static factories from shared options/renderers. Put unavoidable Plate API differences in one narrow adapter.
    - Done: one renderer/configuration definition exists per node feature.

17. **Introduce a document IR for all non-Plate codecs.**
    - Scope: Markdown, HTML, DOCX, Typst serializers and their node switches.
    - How: convert canonical Plate values to a typed document IR in document-core; make codecs IR visitors. Keep Plate official DOCX integration behind one adapter.
    - Done: codecs do not traverse arbitrary Record<string, unknown> Plate nodes.

18. **Replace HTML/Markdown conversion glue with unified.**
    - Scope: markdown.ts, html.ts, markdown-paste.ts, Turndown, heuristic helpers.
    - How: standardize on unified, remark parse/stringify, remark-gfm, remark-math, rehype parse/stringify, plus IR boundary adapters. Delete browser-specific parsing heuristics and Turndown escapes.
    - Done: Markdown and HTML share AST fixtures and a single unsupported-content policy.

19. **Make Typst an IR backend and use typed worker RPC.**
    - Scope: editor/export/typst, lib/typst.ts, worker RPC, media cache, export dialog.
    - How: retain product-owned Typst output as IR visitors/templates. Replace hand-written worker IDs/message plumbing with Comlink or a tiny typed RPC, including cancellation and artifact transfer.
    - Done: UI does not import compiler details and worker restart/cancel is typed.

20. **Unify assets, uploads, imports, and export-media policy.**
    - Scope: upload service/store, image compression, media policy, typst media modules, PDF raster/vision/OCR, import registry.
    - How: define an Asset aggregate and AssetService. Importers output IR plus asset references; renderers resolve the same asset service; run expensive conversion off the UI thread.
    - Done: no renderer fetches arbitrary URLs and temporary asset lifecycle is centralized.

21. **Make imports converter plugins.**
    - Scope: features/imports, lib/document-import, PDF/DOCX extractors, review dialogs, home/sidebar entry points.
    - How: define detect -> parse -> convert-to-IR -> validate -> review -> persist interfaces. Format adapters own conversion only; browser picker/dialogs are thin entry adapters; PDF/DOCX/OCR run in a worker.
    - Done: adding a format does not edit UI flows and every entry invokes the same use case.

### Agent, desktop, frontend

22. **Move agent orchestration to a durable server workflow.**
    - Scope: agent/run-agent.ts (1,016 lines), turns/queue/steering/worker helpers, SSE persistence, agent D1 tables.
    - How: use a Cloudflare Durable Object or Workflows instance per session to own queue order, lease, cancellation, steering, continuation, and durable event sequence. API routes issue commands; providers are adapters; streams subscribe.
    - Done: turns survive browser disconnect and only the workflow changes turn status/advances queue.

23. **Make client agent state one actor.**
    - Scope: agent-controller.ts, agent-chat.tsx, use-agent-queue.ts (727 lines), features/agent-runtime, queue tray, sidebar/input.
    - How: after item 22, use an XState actor/equivalent reducer sourced from server snapshots. Separate visual components from commands and subscribe via React Query/SSE, not focus/BroadcastChannel/poll reconciliation.
    - Done: one client turn model exists and duplicated local queue/terminal reconciliation is gone.

24. **Normalize AI providers and tools around typed capabilities.**
    - Scope: agent/model.ts, provider files, tools, tool-operations, prompts, integrity, title generator, inline-AI.
    - How: define provider-independent request/stream/tool/capability ports. Provider adapters translate only; tools receive typed document-core commands. Put prompt policy/versioning in a registry with eval fixtures.
    - Done: adding a provider/tool does not modify orchestration and provider types do not reach route/UI.

25. **Replace Electron string IPC with typed capability APIs.**
    - Scope: Electron commands/ipc/preload, desktop-bridge, menu adapters, terminal panel, document file port.
    - How: create one typed IPC router, for example generated command map or tRPC transport, shared by preload/renderer. Expose capability APIs instead of generic invoke/on strings; generate menus from command metadata.
    - Done: IPC names/payloads are compile-time checked and renderer files contain no raw channel strings.

26. **Reduce Electron main to a composition root.**
    - Scope: electron/main.ts (486 lines), window factory, runner, terminal manager, updater, tray, deep links, CORS patch.
    - How: instantiate services and register the typed IPC router in main.ts. Put lifecycle coordination in a small DesktopApplication service; delete legacy context fields/patches after verification.
    - Done: main.ts has no business logic and native services have port-level tests without Electron globals.

27. **Recompose frontend around features instead of components dump.**
    - Scope: 298 components, especially document-editor-page.tsx (717 lines), export-dialog.tsx (885), inline-ai.tsx (652), table/agent/sidebar UI.
    - How: move product components beside owning feature use cases. Keep components only for reusable presentation. Split pages into route loader, view-model hook, commands, and layout; lazy-load editor-only panels.
    - Done: features own UI/domain dependencies and cross-feature imports use small public APIs.

28. **Choose one primitive library and one icon library.**
    - Scope: Ariakit, Base UI, Radix, shadcn, Lucide, Phosphor, 70 ui modules.
    - How: standardize on Base UI plus local shadcn-style wrappers (or another explicitly chosen single set) and Phosphor. Migrate by feature, delete duplicates, then remove dependencies.
    - Done: architecture check reports one primitive family, one icon package, and no ui/plate compatibility wrappers.

29. **Clarify client state ownership.**
    - Scope: Zustand stores, React Query hooks, preference storage, imperative getState calls, feature refs.
    - How: React Query owns server state; Zustand/actors own interaction state; a typed storage service owns preferences. Replace global imperative reads with selectors/command hooks.
    - Done: each state field has one owner and rendering tests do not reset hidden singleton state.

30. **Turn quality gates into target enforcement.**
    - Scope: check-architecture, baselines, test tiers, bundle budget, route generation, test harnesses.
    - How: ratchet module size down; forbid as-any outside designated adapters; forbid raw fetch/IPC/DB imports outside adapters; add import-boundary checks; replace mock-heavy tests with contract fixtures and critical E2E flows.
    - Done: no baseline cleanup candidates/forbidden edges remain and CI blocks new glue rather than reporting it.

## Recommended delivery order

1. Items 1-6 establish clean cut lines and stop new glue.
2. Items 7-12 modernize server/API contracts before changing clients.
3. Items 13-21 replace document/editor/import/export in vertical slices, beginning with document-core and feature descriptors.
4. Items 22-24 follow once typed API and document core are stable.
5. Items 25-29 move runtime/UI adapters to the new contracts.
6. Item 30 ratchets in every wave and becomes strict after the migrations.

## Initial handoff tickets

1. MOD-01: land/isolate current agent WIP and add an ownership map.
2. MOD-02: extract packages/contracts and packages/document-core with import-boundary enforcement.
3. MOD-03: remove the identified compatibility facades and update direct imports.
4. MOD-04: convert one low-risk Hono family (usage/telemetry) to native Hono plus typed client as the reference implementation.
5. MOD-05: prototype feature descriptors for paragraph, heading, and callout, then delete their duplicate registry entries.

