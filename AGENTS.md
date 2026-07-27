# AGENTS.md — Underleaf / talex

AI document editor using block composition (cover, section, code, image, math, chart, etc.) → PDF via in-browser Typst WASM.

## Stack

| Layer | Tech |
|---|---|
| Package mgr | bun (v1.2.2, `bun.lock`) |
| Lang | TypeScript (strict, `src/` only) |
| Build | Vite 6 + React 19 + Tailwind CSS v4 |
| Routing | TanStack Router (auto code-splitting, auto-generated `routeTree.gen.ts`) |
| Desktop | Tauri v2 (Rust, `src-tauri/`) |
| API | Cloudflare Pages Functions (`functions/api/`) |
| Storage | IndexedDB (drafts), D1 (users/subs), KV (agent sessions), R2 (releases) |
| Telemetry | Sentry + PostHog + Axiom (CF middleware) |

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | `rm -rf dist` → Vite + Wrangler concurrently |
| `bun run dev:frontend` | Vite only |
| `bun run dev:api` | Wrangler only |
| `bun run dev:desktop` | Kills ports 5173,8788 → `tauri dev` |
| `bun run build` | `bun install && vite build` |
| `bun run build:desktop` | `tauri build` |
| `bun run preview` | `vite preview` |
| `bun run typecheck` | `tsc --noEmit` (only `src/`) |
| `bun run test` | Vitest (watch) |
| `bun run test:run` | Vitest run once |
| `bun run test:coverage` | Vitest run + V8 coverage |

**Verification order**: `typecheck` → `test:run` → `build`

No linter config exists; TS strict mode catches most issues.

## Architecture

- **Routes**: `src/routes/` → TanStack Router plugin auto-generates `src/routeTree.gen.ts` during dev/build. Add a file, re-run dev/build.
- **API proxy** (vite): `/api` → `http://127.0.0.1:8788`. SPA serves all non-API paths via `public/_redirects`: `/* /index.html 200`.
- **API endpoints**: `functions/api/` (agent, auth, drafts, sessions, templates, payments, exports, etc.). CF middleware in `_middleware.ts` adds Axiom structured logging + trace IDs (`x-trace-id`, `traceparent`).
- **Desktop**: Tauri `beforeDevCommand: "bun run dev"`, `beforeBuildCommand: "bun run build"`. Vite envPrefix includes `TAURI_`; build target adjusts for Tauri.
- **PDF**: `@myriaddreamin/typst-ts-web-compiler` WASM, warmed on page load via `requestIdleCallback`. Source viewer exposes raw Typst.
- **AI agent**: `POST /api/agent` SSE stream with tool calling (setBlocks, addBlock, etc.). Chat sessions stored in KV.
- **Icons**: `@phosphor-icons/react` (duotone via `IconContext.Provider` in `main.tsx:62`). `lucide-react` also available.
- **Client storage**: IndexedDB via `@/lib/draft-storage.ts`. Auto-save 1s debounce, version snapshots every 30s (max 100), undo/redo stack 50 states.

## Conventions

- `@/` → `./src/`. `cn()` from `@/lib/utils` for class merging.
- No barrel exports — import directly.
- `crypto.randomUUID()` for IDs (`nanoid` also available).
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
- Test discovery: `src/**/*.test.{ts,tsx}` and `functions/**/*.test.{ts,tsx}`.
- IndexedDB-dependent tests import from `@/lib/draft-storage` directly (no external mock — tests call the real IndexedDB-backed functions; Vitest/jsdom does not provide IndexedDB, so tests either rely on the storage-adapter abstraction or need a polyfill).
