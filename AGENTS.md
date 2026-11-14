# AGENTS.md — Underleaf / talex

AI document editor powered by the Plate editor (rich text, code, image, math, tables, charts, etc.) → PDF by printing HTML/CSS (KaTeX math, Paged.js pagination) in Chromium: the browser for the editor, headless Chromium for the CLI/MCP. The canonical persisted format is `UnderleafDocument` V2: a Plate value plus document metadata, publishing settings, and variables. Product requirements live in `PRD.md` (living doc); `FEATURES.md` is the feature-complete pitch inventory.

## Stack

| Layer | Tech |
|---|---|
| Package mgr | bun (v1.2.2, `bun.lock`) |
| Lang | TypeScript (strict, `src/` only) |
| Build | Vite 6 + React 19 + Tailwind CSS v4 |
| Routing | TanStack Router (auto code-splitting, auto-generated `src/routeTree.gen.ts`) |
| API | Cloudflare Pages Functions (`functions/api/`) |
| Storage | REST API on D1 (drafts), D1 (users/subs), D1 (legacy chat sessions, read-only data retained after the in-app chat was removed), R2 (user data in `underleaf-releases`) |
| Telemetry | Sentry + PostHog + Axiom (CF middleware) |

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | `rm -rf dist` → Vite + Wrangler Pages + the live-room Worker concurrently |
| `bun run dev:rooms` | Live-room Durable Object Worker only (`workers/document-room/`, port 8789) |
| `bun run deploy:rooms` | Deploy the live-room Worker (deploy it before Pages so the `DOCUMENT_ROOMS` binding resolves) |
| `bun run dev:frontend` | Vite only |
| `bun run dev:api` | Wrangler only |
| `bun run build` | Vite production build (Node heap capped at 4 GB) |
| `bun run build:budget` | Production build, then enforce bundle-size budget |
| `bun run perf:documents` | Run document performance benchmark |
| `bun run preview` | `vite preview` |
| `bun run typecheck` | `tsc --noEmit` (`src/`), `functions/`, and every workspace package |
| `bun run test` | Vitest (watch) |
| `bun run test:run` | Vitest run once (at most two workers) |
| `bun run test:coverage` | Vitest run + V8 coverage |
| `bun run test:tiers` | Validate the test inventory, then run unit/contract/adversarial/pipeline/integration projects |
| `bun run test:unit` / `test:contract` / `test:adversarial` | Run one named Vitest tier after inventory validation |
| `bun run test:integration` | Run the integration tier after inventory validation |
| `bun run test:pipeline` | Run the focused Markdown codec and print-media pipeline suite |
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
- **Product surfaces (local vs cloud)**: one editor build serves two products. **Local** (free, no account, offline): the CLI/MCP plus `underleaf open`, which serves the same web editor from a loopback server in the CLI process (`packages/runtime-node/src/local-editor/`) with an in-process live room per `.underleaf` file; the page is marked `window.__UNDERLEAF_LOCAL__` and `src/lib/product-mode.ts` (`isLocalMode()` / `hasCloudFeatures()`) hides sign-in, the document list, version history UI, inline AI and analytics. The CLI package ships the editor build and the font catalog (`scripts/build-cli.mjs`). Local DOCX is unmetered; local templates use the reserved profile `local`. **Cloud** (underleaf.xyz account): synced documents, collaboration, the template marketplace, inline AI and the DOCX quota. `push`/`pull` copy between the two. There is no desktop app and no browser bridge that lets agents drive an open page; agents change documents, and open editors pick the changes up. Live co-editing (`packages/live-room`, a Yjs room hosted by the `DocumentRoom` Durable Object in `workers/document-room/`) is described in `docs/live-editing.md`; every cloud agent write goes through the document's room when the binding exists.
- **Editor and document model**: PlateJS owns editable content. `src/editor/document/schema.ts` defines the V2 persistence boundary; every persisted top-level Plate element has a stable ID and recursive validation rejects duplicate IDs. `use-document.ts` owns document identity/metadata and hydrates Plate with its initial value; autosave persists `editor.children` directly—there is no legacy `Block[]` or Markdown storage round trip (Markdown is only an I/O codec, see below). The document store tracks server versions and save state.
- **Document persistence**: `src/editor/document/storage.ts` and `repository.ts` use `/api/drafts`. V2 documents are Zod-validated client and server side, stored as R2 JSON, indexed in D1, and use optimistic concurrency (`clientVersion` / 409 conflicts). Loads retry briefly to tolerate stale replica reads; page-hide saves use `keepalive` only for small payloads. The server rejects legacy formats with 415. V2 schema changes are in migrations `026_v2_chat_sessions.sql` and `027_v2_drafts_index.sql`.
- **PDF and exports**: one print renderer, `packages/document-export/src/print/` (`renderPrintHtml`), turns a document into print HTML. The editor shows it in the PDF pane (`src/components/print-live-preview.tsx`, built by `src/editor/export/print/print-view.ts`) and the browser's print dialog saves the PDF; the CLI/MCP print the same HTML in headless Chromium (`packages/runtime-node/src/render/print-pdf.ts`), which also measures layout overflow for `layout-overflow-*` diagnostics. Media for the print view is resolved in `src/editor/export/media/`. Export serialization lives under `src/editor/export/`; use the dedicated pipeline tests when changing Markdown or media.
- **Fonts**: bundled catalog in `public/fonts/catalog/`, single source of truth `src/lib/fonts.ts` (ids, CSS family names, categories, files, licenses), loaded by the print view as `@font-face` rules; document-level `publishing.fontFamily` and node-level `fontFamily` are resolved through `resolveFontFamily` (accepts IDs and legacy family names; unknown → document default). Node overrides are scoped to their block so they never leak to following content. Editor UI mirrors fonts via `src/fonts.css` `@font-face` declarations. Add/rebuild fonts via `scripts/fonts/` (see its README); the catalog ships static TTF/OTF files.
- **Mermaid**: rendered in-browser via the `mermaid` package with `htmlLabels: false` so labels become native SVG `<text>` (non-browser SVG renderers used for DOCX/image exports drop `<foreignObject>` HTML). Diagrams whose labels still use `<foreignObject>` (e.g. venn) are detected via `containsForeignObject()` and rasterized to transparent PNGs at compile; the PNG is cached in `mermaidCompileCache` alongside the SVG. Editor + PDF previews scale via the shared `.svg-fit` CSS class.
- **Underleaf Markdown (I/O codec, not storage)**: agents read and write documents in a compact Markdown dialect (GFM, `$…$`/`$$…$$` math, `![caption](url)`, `{#id}` block IDs, `[@key]` citations, bare `@id` cross-references, ```` ```bibtex ```` bibliography, ```` ```underleaf {JSON node} ```` for everything else, pandoc-style YAML front matter for the title block), and the web editor accepts the same grammar on paste. The one parser/serializer lives in `packages/document-export/src/underleaf-md-*.ts` (entry `underleaf-markdown.ts`; headless composition `headless-underleaf-markdown.ts`). Reads: `document read --format compact` / MCP `document_read` `format: "compact"`. Writes: the `insertMarkdown` / `replaceWithMarkdown` / `replaceText` (find-and-replace over plain text, front matter, or the compact Markdown the agent read) / `updatePublishing` (merge) operations are expanded into native operations by an injected `expandOperations` port on the application operation service (wired in `runtime-node` and `functions/api/agent/cloud-routes.ts`), before the pure engine runs; receipts hash the original request. The codec is self-verifying: a block that does not round trip is emitted as an `underleaf` JSON fence. Grammar and measurements: `docs/academic-references.md`.
- **Format specs (preflight)**: `underleaf check <doc> --against <spec-id | spec.json>` (MCP `underleaf_read` `document_check_against`, built-ins listed by `format_specs`) checks a document against a `FormatSpec` (`packages/contracts/src/format-spec.ts`: page, type, length, structure and integrity rules, all optional). The evaluator is pure (`packages/document-core/src/format-spec.ts`, `evaluateFormatSpec(document, spec, {measured?})`); it returns `format-*` diagnostics (integrity rules keep the existing `reference-*`/`citation-*`/`layout-overflow-*` codes) plus `clean`, `complete` and `skipped`. Page count and layout overflow come from one print render (`packages/runtime-node/src/check/format-spec-check.ts`); with `--no-render`, or if the render fails, those rules are reported as `format-rule-skipped`, never as passing. Type rules read document-level publishing settings (per-block font overrides are not checked). The built-in specs (`generic-article`, `generic-conference-two-column`, `generic-thesis`, in `format-spec-builtin.ts`) are generic and name no institution; a spec that names one must cite its public source in `source` and contain only rules stated there.
- **LaTeX source export**: `render --format latex` (MCP `underleaf_render` `format: "latex"`) writes one `<title>-latex.zip` holding `main.tex`, `references.bib` (when there is a bibliography) and `figures/`. The serializer is the pure function `serializeLatex` in `packages/document-export/src/latex/` (V2 document plus the list of node IDs that have an image file, to `{ tex, bib, assets, diagnostics }`); `packages/runtime-node/src/render/latex.ts` zips it with the prepared media (charts, diagrams and drawings come from the same media path as PDF, SVG/GIF/WebP are converted to PNG). Citations are BibTeX with natbib (`\citep`/`\citet`, stock `unsrtnat`/`plainnat`), not biblatex, because journals ask for a BibTeX `.bbl`. Conference maps to a two-column article, thesis (`chapterBreaks`) to `report`. Text is escaped by `escape.ts`; stored math is vetted by `math.ts` and written as text when it could close its own `$`, comment out a line or read files. Blocks with no LaTeX form become a `% UNDERLEAF: ... omitted` comment plus a diagnostic naming the block. Fonts, line spacing, cover pages and custom table borders are not exported. Tests never need TeX installed; the output was compiled by hand with pdflatex/latexmk.
- **Inline AI**: `POST /api/inline-ai` for per-node rewrite/grammar/summarize/formal, math, table/chart (structured JSON), and mermaid (`context: "mermaid"`). Mermaid proposals are validated client-side: `MermaidInlineAi` renders the model output with `renderMermaid` before showing it and retries (max 2) with the rejected output + render error appended to the prompt.
- **External agents**: there is no in-app chat agent. Agents (Claude Code, Codex) drive Underleaf through the CLI (`packages/cli`) and MCP server (`packages/mcp-server`), which call the cloud document routes in `functions/api/agent/` (`/api/agent/documents`, `/api/agent/capabilities`, `/api/agent/operations`, `/api/changes`) with scoped agent tokens issued by device authorization (`functions/api/_services/auth/agent-*`, `functions/api/middleware/agent-bearer.ts`). Legacy `chat_sessions*` D1 tables are left in place but no code reads them. Local files and cloud documents are separate: `underleaf push`/`pull` (MCP `underleaf_copy`) make one-way copies and nothing stays linked. KV is used for templates, rate limits, auth state, and download counters. `scripts/agent-benchmark/` runs a small model on the same report or resume in LaTeX and through the MCP and counts turns, tokens and errors; use it to check that a tool or grammar change makes agents faster. The MCP `tools/list` is consolidated into 12 `action`-based tools (one read-only `underleaf_read` holding every read action, the rest mutating) (`packages/mcp-server/src/tools/`, helper `action-tool.ts`) and capped at 8,000 estimated tokens by `tool-budget.test.ts`; add new capabilities as actions and move long guidance into `underleaf://guide/*` resources.
- **Icons**: `@phosphor-icons/react` (duotone via `IconContext.Provider` in `main.tsx:62`). `lucide-react` also available.
- **Draft storage**: REST API (`/api/drafts/`) — cloud-backed R2 V2 document objects with a D1 metadata index. No IndexedDB usage or legacy filesystem adapter remains.
- **Client state**: V2 document autosave debounces for 1.5 seconds. Plate owns content/undo semantics; document metadata and persistence state live in the document store.
- **Version history**: every committed save is a version. Cloud: each save already writes an immutable R2 object plus a `draft_commits` row; migration `053_version_history.sql` adds who made it and a one-line summary, `GET /api/drafts/:id/versions[/:n]` (`functions/api/_services/drafts/versions/service.ts`) lists and reads them, folding a person's saves within 10 minutes into one entry. This covers editor autosave, live-room saves and agent writes (the room saves people's pending edits as their own version before applying an agent write). Local files: `.<name>.history/` beside the file (`packages/runtime-node/src/history/local-store.ts`), written on every CLI/MCP commit and by the editor file bridge; a change made outside Underleaf is recorded before the next write. Named checkpoints (`version_snapshots`, local `.versions`) are listed alongside. Restore and `document undo` are ordinary `replaceDocumentState` writes with an envelope `reason`, so a rollback is itself a version.
- **External component registries**: `dither-kit.json` (chart components), `components.json` (shadcn/ui). `skills-lock.json` pins the "grill-me" agent skill.

## Maintainability guardrails

- `TEST_TIERS.md` documents the six Vitest projects and `scripts/check-test-tiers.mjs` rejects unclassified tests.
- `scripts/check-architecture.mjs` checks production module size (default 500 lines), import cycles, directional runtime boundaries, and known duplicate UI/icon package families. Existing exceptions are explicit in `scripts/architecture-baseline.json`; update that file only after reviewing a deliberate exception.
- `scripts/check-bundle-budget.mjs` keeps the existing shell/editor/CSS budgets and prints route/editor/print/vendor chunk totals plus duplicate UI/icon library impact. `scripts/bundle-budget-baseline.json` is a compact machine-readable before/after reference; refresh it with `node scripts/check-bundle-budget.mjs --update-baseline` after an intentional bundle change.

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
- Test discovery: `src/**/*.test.{ts,tsx}`, `functions/**/*.test.{ts,tsx}`, and `packages/**/*.test.{ts,tsx}`. Adversarial migration/regression tests live beside the document code and in `src/editor/adversarial/`.
- **Memory constraint**: This repo is developed on an 8 GB M1 Mac. Avoid spawning multiple `bun run test:run` processes or highly parallel Vitest workers. The standard configuration and `test:run` already cap Vitest at two workers.
- The focused pipeline configuration applies 100% thresholds to the Markdown codec and print-media path. Run it for changes to `src/editor/export/`.
