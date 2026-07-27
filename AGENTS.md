# AGENTS.md — Underleaf

AI document editor that composes blocks (cover, section, code, image, math, chart, etc.) into PDFs via in-browser Typst WASM.

| Property | Value |
|---|---|
| PM | bun v1.2.2 |
| Lang | TypeScript (strict) |
| Build | Vite 6 |
| UI | React 19 |
| Desktop | Tauri v2 (Rust) |
| API | Cloudflare Pages Functions |
| KV | `AGENT_SESSIONS` (chat sessions) |
| D1 | `DB` (underleaf) |
| R2 | `RELEASES_BUCKET` (underleaf-releases) |

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | Vite + Wrangler concurrently (deletes `dist/` first) |
| `bun run dev:frontend` | Vite only |
| `bun run dev:api` | Wrangler only |
| `bun run dev:desktop` | `tauri dev` (kills ports 5173,8788 first) |
| `bun run build` | `bun install && vite build` |
| `bun run build:desktop` | `tauri build` |
| `bun run typecheck` | `tsc --noEmit` (checks `src/` only) |
| `bun run test` | Vitest (watch) |
| `bun run test:run` | Vitest once |
| `bun run test:coverage` | Vitest + V8 coverage |

**Verification order**: `typecheck` → `test:run` → `build`

## Architecture

- SPA with 15+ routes in `src/routes/`; route tree auto-generated to `src/routeTree.gen.ts` — re-run `bun run dev` or `bun run build` to regenerate after adding routes.
- API layer in `functions/api/` (dozens of endpoints: agent, auth, drafts, sessions, templates, payments, exports, waitlist, etc.). Dev proxy: `/api` → `http://127.0.0.1:8788`.
- Desktop: Tauri v2 app in `src-tauri/` (Rust). `tauri.conf.json` sets dev URL to `localhost:5173`, frontend dist to `dist/`. Vite config sets `envPrefix: ["VITE_", "TAURI_"]` and adjusts build targets for Tauri.
- Icons: `@phosphor-icons/react` (duotone weight via `IconContext.Provider` in `main.tsx:62`). Also has `lucide-react` but Phosphor is primary in editor routes.
- AI assistant streams via SSE at `POST /api/agent` with tool calling (setBlocks, addBlock, etc.). Chat sessions stored in KV.
- PDF compilation: `@myriaddreamin/typst-ts-web-compiler` in-browser via WASM. Warmed on page load via `requestIdleCallback`.

## Conventions

- `cn()` from `@/lib/utils` for class merging. Path alias `@/` → `./src/`.
- No barrel exports — import directly from file paths.
- `crypto.randomUUID()` for IDs (`nanoid` also available in deps).
- `zod` v4 for validation.
- `@phosphor-icons/react` icons use `className="size-4"`.
- Dark mode via `.dark` class on `<html>`, `localStorage` key `"theme"`, default `"system"`.
- Drafts auto-save to IndexedDB (1s debounce), version snapshots every 30s (max 50), undo/redo stack 50 states. Keyboard shortcuts: `Ctrl+S` save, `Ctrl+Z`/`Ctrl+Shift+Z` undo/redo, `Ctrl+N` new draft, `Ctrl+Enter` compile.

## Setup

- Copy `.env.example` → `.env` (Vite client vars). Copy `.dev.vars` → fill in CF secrets (Groq, Gemini, etc.).
- No linter config found. TypeScript strict mode catches most issues.

## Testing

- Vitest with `jsdom` + `globals: true`. Setup: `src/test/setup.ts`.
- Test discovery: `src/**/*.test.{ts,tsx}` and `functions/**/*.test.{ts,tsx}`.
- IndexedDB-dependent tests require `fake-indexeddb` (in devDeps, mocked in setup).
- Test files exist in both `src/` and `functions/api/` directories.