# AGENTS.md — Underleaf / talex

AI document editor using block composition (cover, section, code, image, math, chart, etc.) → PDF via in-browser Typst WASM. Product requirements live in `PRD.md` (living doc); `FEATURES.md` is the feature-complete pitch inventory.

## Stack

| Layer | Tech |
|---|---|
| Package mgr | bun (v1.2.2, `bun.lock`) |
| Lang | TypeScript (strict, `src/` only) |
| Build | Vite 6 + React 19 + Tailwind CSS v4 |
| Routing | TanStack Router (auto code-splitting, auto-generated `src/routeTree.gen.ts`) |
| Desktop | Electron (main/preload in `electron/`, `node-pty`, `electron-updater`) |
| API | Cloudflare Pages Functions (`functions/api/`) |
| Storage | REST API on D1 (drafts), D1 (users/subs), D1 (chat sessions), R2 (user data in `underleaf-releases`, release artifacts in `underleaf-releases-dist`) |
| Telemetry | Sentry + PostHog + Axiom (CF middleware) |

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | `rm -rf dist` → Vite + Wrangler concurrently |
| `bun run dev:frontend` | Vite only |
| `bun run dev:api` | Wrangler only |
| `bun run dev:desktop` | Vite+Wrangler up → builds `electron/` with esbuild → `electron .` (see `electron/dev-desktop.mjs`) |
| `bun run build` | `bun install && vite build` |
| `bun run build:electron` | esbuild `electron/main.ts` + `electron/preload.ts` → `dist-electron/` |
| `bun run dev:electron` | `electron .` (uses `dist-electron/`, needs `build:electron` first) |
| `bun run dist:mac` | electron-builder → dmg + zip + `latest-mac.yml` |
| `bun run preview` | `vite preview` |
| `bun run typecheck` | `tsc --noEmit` (only `src/`) + `tsc -p electron/tsconfig.json` (only `electron/`) |
| `bun run test` | Vitest (watch) |
| `bun run test:run` | Vitest run once |
| `bun run test:coverage` | Vitest run + V8 coverage |

**Verification order**: `typecheck` → `test:run` → `build`

No linter config exists; TS strict mode catches most issues.

## Architecture

- **Routes**: `src/routes/` → TanStack Router plugin auto-generates `src/routeTree.gen.ts` during dev/build. Add a file, re-run dev/build.
- **API proxy** (vite): `/api` → `http://127.0.0.1:8788`. SPA serves all non-API paths via `public/_redirects`: `/* /index.html 200`. Only `/api/*` and `/updates/*` are Cloudflare Pages function routes (`public/_routes.json`).
- **API endpoints**: `functions/api/` (agent, auth, drafts, sessions, templates, payments, exports, etc.). CF middleware in `_middleware.ts` adds Axiom structured logging + trace IDs (`x-trace-id`, `traceparent`).
- **Desktop**: Electron main/preload (`electron/main.ts`, `electron/preload.ts`). Pure IPC/command/menu logic lives in testable modules (`electron/commands.ts`, `electron/menu.ts`, `electron/runner.ts`); `main.ts` is a thin bootstrapper wiring Electron + `node-pty` into those ports. IPC whitelist is `COMMANDS` in `electron/commands.ts`; menu action ids are pinned via `src/lib/desktop-menu-actions.ts` and asserted against the renderer handler map in `electron/menu.test.ts`. `bun run rebuild` rebuilds native deps (`node-pty`) for Electron.
- **PDF**: `@myriaddreamin/typst-ts-web-compiler` WASM, warmed on page load via `requestIdleCallback`. Source viewer exposes raw Typst.
- **Fonts**: bundled catalog in `public/fonts/catalog/`, single source of truth `src/lib/fonts.ts` (ids, Typst family names, categories, files, licenses). Preloaded into the WASM via `catalogFontUrls()` in `src/lib/typst.ts`; doc-level font via `pdfOptions.fontFamily`, per-block via `WithTextFont.fontFamily` (13 text blocks) — both resolved through `resolveFontFamily` (accepts ids and legacy family names; unknown → document default, never a wrong font). Per-block overrides render as a scoped `#block[#set text(font: ...)]` wrapper (never leaks to the next block). Editor UI mirrors fonts via `src/fonts.css` @font-face declarations. Add/rebuild fonts via `scripts/fonts/` (see its README); the compiler supports TTF/OTF only — no WOFF2, no variable-font axes.
- **Mermaid**: rendered in-browser via the `mermaid` package with `htmlLabels: false` so labels become native SVG `<text>` (Typst's SVG renderer drops `<foreignObject>` HTML). Diagrams whose labels still use `<foreignObject>` (e.g. venn) are detected via `containsForeignObject()` and rasterized to transparent PNGs at compile; the PNG is cached in `mermaidCompileCache` alongside the SVG. Editor + PDF previews scale via the shared `.svg-fit` CSS class.
- **Inline AI**: `POST /api/inline-ai` for per-block rewrite/grammar/summarize/formal, math, table/chart (structured JSON), and mermaid (`context: "mermaid"`). Mermaid proposals are validated client-side: `MermaidInlineAi` renders the model output with `renderMermaid` before showing it and retries (max 2) with the rejected output + render error appended to the prompt.
- **AI agent**: `POST /api/agent` SSE stream with tool calling (setBlocks, addBlock, etc.). Chat sessions stored in D1 (`chat_sessions`). KV is used for templates, rate limits, auth state, and download counters.
- **Icons**: `@phosphor-icons/react` (duotone via `IconContext.Provider` in `main.tsx:62`). `lucide-react` also available.
- **Draft storage**: REST API (`/api/drafts/`) — cloud-backed (R2 objects + D1 index). Electron desktop has an alternative filesystem backend via `storage-adapter.ts`. No IndexedDB usage remains.
- **Client state**: Auto-save 1.5s debounce via `use-draft.ts`, version snapshots every 30s (max 100), undo/redo stack 50 states.
- **External component registries**: `dither-kit.json` (chart components), `components.json` (shadcn/ui). `skills-lock.json` pins the "grill-me" agent skill.

## Conventions

- `@/` → `./src/`. `cn()` from `@/lib/utils` for class merging.
- No barrel exports — import directly.
- `crypto.randomUUID()` for IDs (`nanoid` also available for short IDs via `genDraftId()`).
- Zod v4 for validation.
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
- Test discovery: `src/**/*.test.{ts,tsx}`, `functions/**/*.test.{ts,tsx}`, and `electron/**/*.test.{ts,tsx}`.
- **Memory constraint**: This repo is developed on an 8 GB M1 Mac. Avoid spawning multiple `bun run test:run` processes or highly parallel Vitest workers. Reuse existing test processes when possible. If out-of-memory errors occur, add `--maxWorkers=2` (or lower) to `vitest run` to limit concurrency.
