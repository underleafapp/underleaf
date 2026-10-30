# AGENTS.md — Underleaf / talex

AI document editor powered by the Plate editor (rich text, code, image, math, tables, charts, etc.) → PDF via in-browser Typst WASM. The canonical persisted format is `UnderleafDocument` V2: a Plate value plus document metadata, publishing settings, and variables. Product requirements live in `PRD.md` (living doc); `FEATURES.md` is the feature-complete pitch inventory.

## Stack

| Layer | Tech |
|---|---|
| Package mgr | bun (v1.2.2, `bun.lock`) |
| Lang | TypeScript (strict, `src/` only) |
| Build | Vite 6 + React 19 + Tailwind CSS v4 |
| Routing | TanStack Router (auto code-splitting, auto-generated `src/routeTree.gen.ts`) |
| Desktop | Electron (main/preload in `electron/`, `node-pty`, `electron-updater`) |
| API | Cloudflare Pages Functions (`functions/api/`) |
| Storage | REST API on D1 (drafts), D1 (users/subs), D1 (legacy chat sessions, read-only data retained after the in-app chat was removed), R2 (user data in `underleaf-releases`, release artifacts in `underleaf-releases-dist`) |
| Telemetry | Sentry + PostHog + Axiom (CF middleware) |

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | `rm -rf dist` → Vite + Wrangler concurrently |
| `bun run dev:frontend` | Vite only |
| `bun run dev:api` | Wrangler only |
| `bun run dev:desktop` | Vite+Wrangler up → builds `electron/` with esbuild → `electron .` (see `electron/dev-desktop.mjs`) |
| `bun run build` | Vite production build (Node heap capped at 4 GB) |
| `bun run build:budget` | Production build, then enforce bundle-size budget |
| `bun run perf:documents` | Run document performance benchmark |
| `bun run build:electron` | esbuild `electron/main.ts` + `electron/preload.ts` → `dist-electron/` |
| `bun run dev:electron` | `electron .` (uses `dist-electron/`, needs `build:electron` first) |
| `bun run dist:mac` | electron-builder → dmg + zip + `latest-mac.yml` |
| `bun run preview` | `vite preview` |
| `bun run typecheck` | `tsc --noEmit` (only `src/`) + `tsc -p electron/tsconfig.json` (only `electron/`) |
| `bun run test` | Vitest (watch) |
| `bun run test:run` | Vitest run once (at most two workers) |
| `bun run test:coverage` | Vitest run + V8 coverage |
| `bun run test:tiers` | Validate the test inventory, then run unit/contract/adversarial/pipeline/Electron/integration projects |
| `bun run test:unit` / `test:contract` / `test:adversarial` | Run one named Vitest tier after inventory validation |
| `bun run test:electron` / `test:integration` | Run the Electron or integration tier after inventory validation |
| `bun run test:pipeline` | Run the focused Markdown → Typst/PDF pipeline suite |
| `bun run test:pipeline:coverage` | Run the pipeline suite with 100% coverage thresholds |
| `bun run check:architecture` | Check module-size, import-cycle, layer-boundary, and duplicate-library baselines |
| `bun run check:architecture:update-baseline` | Intentionally record reviewed architecture exceptions |
| `bun run check:bundle` | Enforce bundle budgets and print chunk/dependency deltas against the baseline |
| `bun run check:bundle:update-baseline` | Intentionally record reviewed bundle metrics after a build |

**Verification order**: `typecheck` → `test:run` → `build`

No linter config exists; TS strict mode catches most issues.

## Architecture

- **Routes**: `src/routes/` → TanStack Router plugin auto-generates `src/routeTree.gen.ts` during dev/build. Add a file, re-run dev/build.
- **API proxy** (vite): `/api` → `http://127.0.0.1:8788`. SPA serves all non-API paths via `public/_redirects`: `/* /index.html 200`. Only `/api/*` and `/updates/*` are Cloudflare Pages function routes (`public/_routes.json`).
- **API endpoints**: `functions/api/` (agent cloud-document routes, auth, drafts, templates, payments, exports, etc.). CF middleware in `_middleware.ts` adds Axiom structured logging + trace IDs (`x-trace-id`, `traceparent`).
- **Desktop**: Electron main/preload (`electron/main.ts`, `electron/preload.ts`). Pure IPC/command/menu logic lives in testable modules (`electron/commands.ts`, `electron/menu.ts`, `electron/runner.ts`); `main.ts` is a thin bootstrapper wiring Electron + `node-pty` into those ports. IPC whitelist is `COMMANDS` in `electron/commands.ts`; menu action ids are pinned via `src/lib/desktop-menu-actions.ts` and asserted against the renderer handler map in `electron/menu.test.ts`. `bun run rebuild` rebuilds native deps (`node-pty`) for Electron.
- **Editor and document model**: PlateJS owns editable content. `src/editor/document/schema.ts` defines the V2 persistence boundary; every persisted top-level Plate element has a stable ID and recursive validation rejects duplicate IDs. `use-document.ts` owns document identity/metadata and hydrates Plate with its initial value; autosave persists `editor.children` directly—there is no legacy `Block[]` or Markdown storage round trip (Markdown is only an I/O codec, see below). The document store tracks server versions and save state.
- **Document persistence**: `src/editor/document/storage.ts` and `repository.ts` use `/api/drafts`. V2 documents are Zod-validated client and server side, stored as R2 JSON, indexed in D1, and use optimistic concurrency (`clientVersion` / 409 conflicts). Loads retry briefly to tolerate stale replica reads; page-hide saves use `keepalive` only for small payloads. The server rejects legacy formats with 415. V2 schema changes are in migrations `026_v2_chat_sessions.sql` and `027_v2_drafts_index.sql`.
- **PDF and exports**: `@myriaddreamin/typst-ts-web-compiler` WASM, warmed on page load via `requestIdleCallback`. Source viewer exposes raw Typst. Export serialization lives under `src/editor/export/`; use the dedicated pipeline tests when changing Markdown, Typst, media, or template escaping.
- **Fonts**: bundled catalog in `public/fonts/catalog/`, single source of truth `src/lib/fonts.ts` (ids, Typst family names, categories, files, licenses). Preloaded into the WASM via `catalogFontUrls()` in `src/lib/typst.ts`; document-level `publishing.fontFamily` and node-level `fontFamily` are resolved through `resolveFontFamily` (accepts IDs and legacy family names; unknown → document default). Node overrides render as scoped Typst so they never leak to following content. Editor UI mirrors fonts via `src/fonts.css` `@font-face` declarations. Add/rebuild fonts via `scripts/fonts/` (see its README); the compiler supports TTF/OTF only—no WOFF2 or variable-font axes.
- **Mermaid**: rendered in-browser via the `mermaid` package with `htmlLabels: false` so labels become native SVG `<text>` (Typst's SVG renderer drops `<foreignObject>` HTML). Diagrams whose labels still use `<foreignObject>` (e.g. venn) are detected via `containsForeignObject()` and rasterized to transparent PNGs at compile; the PNG is cached in `mermaidCompileCache` alongside the SVG. Editor + PDF previews scale via the shared `.svg-fit` CSS class.
- **Underleaf Markdown (I/O codec, not storage)**: agents read and write documents in a compact Markdown dialect (GFM, `$…$`/`$$…$$` math, `![caption](url)`, `{#id}` block IDs, `[@key]` citations, bare `@id` cross-references, ```` ```bibtex ```` bibliography, ```` ```underleaf {JSON node} ```` for everything else), and the web editor accepts the same grammar on paste. The one parser/serializer lives in `packages/document-export/src/underleaf-md-*.ts` (entry `underleaf-markdown.ts`; headless composition `headless-underleaf-markdown.ts`). Reads: `document read --format compact` / MCP `document_read` `format: "compact"`. Writes: the `insertMarkdown` / `replaceWithMarkdown` operations are expanded into native operations by an injected `expandOperations` port on the application operation service (wired in `runtime-node` and `functions/api/agent/cloud-routes.ts`), before the pure engine runs; receipts hash the original request. The codec is self-verifying: a block that does not round trip is emitted as an `underleaf` JSON fence. Grammar and measurements: `docs/academic-references.md`.
- **Inline AI**: `POST /api/inline-ai` for per-node rewrite/grammar/summarize/formal, math, table/chart (structured JSON), and mermaid (`context: "mermaid"`). Mermaid proposals are validated client-side: `MermaidInlineAi` renders the model output with `renderMermaid` before showing it and retries (max 2) with the rejected output + render error appended to the prompt.
- **External agents**: there is no in-app chat agent. Agents (Claude Code, Codex) drive Underleaf through the CLI (`packages/cli`) and MCP server (`packages/mcp-server`), which call the cloud document routes in `functions/api/agent/` (`/api/agent/documents`, `/api/agent/capabilities`, `/api/agent/operations`, `/api/changes`) with scoped agent tokens issued by device authorization (`functions/api/_services/auth/agent-*`, `functions/api/middleware/agent-bearer.ts`). Legacy `chat_sessions*` D1 tables are left in place but no code reads them. KV is used for templates, rate limits, auth state, and download counters. The MCP `tools/list` is consolidated into 12 `action`-based tools (one read-only `underleaf_read` holding every read action, the rest mutating) (`packages/mcp-server/src/tools/`, helper `action-tool.ts`) and capped at 8,000 estimated tokens by `tool-budget.test.ts`; add new capabilities as actions and move long guidance into `underleaf://guide/*` resources.
- **Icons**: `@phosphor-icons/react` (duotone via `IconContext.Provider` in `main.tsx:62`). `lucide-react` also available.
- **Draft storage**: REST API (`/api/drafts/`) — cloud-backed R2 V2 document objects with a D1 metadata index. No IndexedDB usage or legacy filesystem adapter remains.
- **Client state**: V2 document autosave debounces for 1.5 seconds; snapshots are throttled and generated every 60 seconds. Plate owns content/undo semantics; document metadata and persistence state live in the document store.
- **External component registries**: `dither-kit.json` (chart components), `components.json` (shadcn/ui). `skills-lock.json` pins the "grill-me" agent skill.

## Maintainability guardrails

- `TEST_TIERS.md` documents the six Vitest projects and `scripts/check-test-tiers.mjs` rejects unclassified tests.
- `scripts/check-architecture.mjs` checks production module size (default 500 lines), import cycles, directional runtime boundaries, and known duplicate UI/icon package families. Existing exceptions are explicit in `scripts/architecture-baseline.json`; update that file only after reviewing a deliberate exception.
- `scripts/check-bundle-budget.mjs` keeps the existing shell/editor/CSS budgets and prints route/editor/Typst/vendor chunk totals plus duplicate UI/icon library impact. `scripts/bundle-budget-baseline.json` is a compact machine-readable before/after reference; refresh it with `node scripts/check-bundle-budget.mjs --update-baseline` after an intentional bundle change.

## Conventions

- `@/` → `./src/`. `cn()` from `@/lib/utils` for class merging.
- No barrel exports — import directly.
- `crypto.randomUUID()` for IDs (`nanoid` also available for short IDs via `genDraftId()`).
- Zod v4 for validation.
- Preserve the V2 persistence boundary: validate untrusted document payloads, maintain unique Plate node IDs, and do not reintroduce legacy block or Markdown *storage* bridges. Documents are always stored as V2 Plate JSON. Underleaf Markdown (agent reads/writes via compact reads and `insertMarkdown`/`replaceWithMarkdown`, web paste) is an I/O codec at the edges only: it must never be persisted as the document, and its parser stays the single shared implementation in `packages/document-export`.
- Phosphor icons use `className="size-4"`.
- Dark mode via `.dark` class on `<html>`, `localStorage` key `"theme"`, default `"system"`.
- Babel plugin `react-compiler` enabled in vite config (`target: "19"`).
- Stale bundle auto-reload: `vite:preloadError` handler in `main.tsx` refreshes with `?_t=` cache-bust (session guard prevents loops).
- Post-checkout polling: `__root.tsx` polls `/refreshUser` up to 30s after checkout redirect.

## Setup

1. `cp .env.example .env` (Vite client vars: PostHog, Sentry, APP_ENV).
2. `cp .dev.vars` — fill in CF secrets (Groq, Gemini, Axiom, etc.). `.dev.vars` is gitignored.

## Testing

- Vitest + jsdom + globals. Setup: `src/test/setup.ts` (mocks crypto, localStorage, matchMedia, ResizeObserver, IntersectionObserver, clipboard).
- Test discovery: `src/**/*.test.{ts,tsx}`, `functions/**/*.test.{ts,tsx}`, and `electron/**/*.test.{ts,tsx}`. Adversarial migration/regression tests live beside the document code and in `src/editor/adversarial/`.
- **Memory constraint**: This repo is developed on an 8 GB M1 Mac. Avoid spawning multiple `bun run test:run` processes or highly parallel Vitest workers. The standard configuration and `test:run` already cap Vitest at two workers.
- The focused pipeline configuration applies 100% thresholds to the Markdown → Typst serialization path. Run it for changes to `src/editor/export/` or Typst template/escaping code.
