# AGENTS.md — Underleaf

Local-first AI document editor (Electron desktop app on macOS/Windows/Linux; optional Google sign-in only for share links). Plate editor in React; files, history, agents, and MCP in Rust (`crates/*`); Chromium prints PDFs. Canonical persisted format: `UnderleafDocument` V2 (Plate value + metadata, publishing settings, variables).

## Commands

- `bun run dev` — public website only; the editor runs in the desktop app (`bun run build:desktop`, or `bun run app`).
- `bun run build:wasm` — builds the Rust Markdown parser WASM (`crates/underleaf-wasm`) into `src/generated` (untracked); `bun run build` runs it first.
- `bun run perf:app` — app responsiveness benchmark (requires e2e build; compare with `E2E_PAGES=<dist>`).
- Website deploy: `cd worker && npx cf deploy`.

**Verification** (`bun run verify` runs 1–4):
1. `bun run typecheck`
2. `bun run test:tooling` (guardrail tests, `check:architecture`, `check-repo-rules.mjs`)
3. `bun run test:run` (or `bunx vitest run <file>`; keep Vitest at ≤2 workers)
4. `bun run build:budget` (WASM + web/app build + site + gzip budget check)
5. Conditional: `crates/*` → `cargo test --workspace --locked` (+ `bun run build:wasm` for `underleaf-wasm`/`underleaf-markdown`); `apps/desktop/*` → `bun apps/desktop/build.ts`; editor UI/layout/print → matching `e2e/tests/*.spec.ts`.

## Architecture

- **Routes & build**: `src/routes/` (TanStack Router auto-generates `src/routeTree.gen.ts`). One build serves both the static public site (`/`, `/write`, help, blog, privacy, terms) and the desktop app (`underleaf://` scheme sets `window.__UNDERLEAF_LOCAL__` via `src/lib/product-mode.ts`, where `/` is `src/features/local/local-home.tsx` and `/live/$sessionId` is the editor). `scripts/build-site.tsx` pre-renders SEO HTML, Markdown copies, `/docs/{authoring,visuals,operations}.md`, `sitemap.xml`, `robots.txt`, `llms.txt`, `llms-full.txt`, and `dist/app.html`. New public routes need an entry in `src/site/site-pages.ts`; keep `src/lib/help-content.ts` accurate.
- **Browser editor (`/write`)**: `src/features/browser-editor/` runs `DocumentEditorPage` with one browser draft (`merge-drafts.ts` over `BroadcastChannel`), no AI agent, and no PDF export (Download opens `download-dialog.tsx`).
- **Engine commands**: `crates/underleaf-engine` answers `library_*`, `editor_*`, `agents_*`, `inline_ai`, and `mcp_*` (forwarded by `apps/desktop/src/main.ts`, which handles dialogs, windows, and `pdf_*`). Launcher cards preview the opening blocks via `library_preview`; templates include their preview blocks in `library_templates`. Every command the page invokes must be in `ENGINE_COMMANDS` (`scripts/check-repo-rules.mjs` checks parity).
- **Local agents (`src/features/local-agent/`, `crates/underleaf-agents`)**: Chipi runs Claude, Codex, Antigravity, or OpenCode locally. Antigravity/OpenCode use ACP (`acp.rs`). `agents_run` (`crates/underleaf-engine/src/agents.rs`) streams one run per file and cancels the process group. Wire types: `packages/contracts/src/agent/local-agent.ts`.
  - **Boundaries**: bundled `underleaf-mcp` is the only MCP server. `--document` restricts writes to the open document. Chat history is HMAC-sealed per install; display unsealed chats without resuming or using their source folders.
  - **Commands**: `underleaf_run` (`crates/underleaf-mcp/src/run_command.rs`) requires `--commands ask|turbo`. Default `ask` waits up to 15 min via authenticated loopback approval (`crates/underleaf-engine/src/approvals.rs`). Preserve validation, bounded ANSI output, document cwd, and process-group cleanup.
  - **Review & sources**: `document-bridge.ts`/`turn-changes.ts` track block changes; `src/features/review/` renders inline word decorations (`change-marks-kit.tsx`, never content) and `review-bar.tsx` (both app turns and outside edits via `review_changes.rs`). `apply-outside.ts` and `rebase-history.ts` preserve caret and undo history. `agents_attach` stores files in `<name>.assets/attachments/` (25 MiB max); agents read material via `underleaf_sources` (`crates/underleaf-mcp/src/sources.rs`).
- **External agents & served editor**: `crates/underleaf-mcp` (`underleaf-mcp` and `underleaf` CLI) groups tool actions in `crates/underleaf-mcp/src/actions.rs` (`surface.rs` generates schemas; `assets/tools.json` holds descriptions/refinements; long docs go in `underleaf://guide/*`). `underleaf open` and MCP `open` serve the editor on `127.0.0.1` (see `CLAUDE.md`). Settings > AI (`connect-apps.tsx`) gives a pasteable prompt from `src/lib/agent-setup-prompt.ts` (kept in sync with `public/install.sh` / `install.ps1` by test).
- **Selection, citations & find by meaning**: selections attach `SELECTION_RULE` (`crates/underleaf-agents/src/commands.rs`). `[Heading](#block-<id>)` links jump and flash via `src/features/block-jump/`. Cmd+F sparkle button runs tool-free semantic search (`src/features/find/meaning.ts`, `use-meaning-search.ts`).
- **Editor & document model**: PlateJS owns editable state. `packages/document-core/src/schema.ts` defines the V2 boundary (stable unique node IDs enforced recursively). `use-document.ts` hydrates Plate; autosave (`use-desktop-room.ts`, 300 ms debounce) persists `editor.children` directly with block-level 3-way merge. Version history lives in `.<name>.history/` (`crates/underleaf-store`).
- **Page view, editing & print**: Chromium prints the editor's layout (`apps/desktop/src/print.ts`, `src/lib/print-mode.ts`). `src/features/page-view/` scopes print CSS (`sheet-css.ts`) and paginates via DOM spacing (`pagination.ts`, `use-page-layout.ts`). Continuous mode (`view-mode-store.ts`) disables pagination and reflows narrow windows. Bottom `editor-dock.tsx` holds paragraph/insert controls; selection toolbar (`editor-toolbar-buttons.tsx`) holds marks only (never duplicate controls). Side panel (`src/features/page-settings/page-settings-panel.tsx`): Chipi, Format (`format-tab.tsx`), History (`src/features/history/`). `placePage` reserves outline space.
  - **Openers & styling**: a document opens with a cover or title block, never both (`packages/document-core/src/opener.ts`, `src/components/editor/opener-transforms.ts`). Edit in place via `edit-in-place.tsx` / `entry-pages.tsx`; structured content in `block-editor-popover.tsx`; mark on-page UI `data-underleaf-ui`. Store style deltas against `publishing.theme` (`packages/document-core/src/theme.ts`, `style.ts`). Fresh draft defaults: `packages/document-core/src/new-document.json` and `<config>/new-documents.json` (`crates/underleaf-editor/src/new_documents.rs`).
- **Exports & PDF**: Export dialog downloads PDF (`src/editor/export/print/print-document.ts`), DOCX, Markdown, HTML, plain text, `.uleaf`. Shared TOC (`print/toc.ts`) excludes headings inside tables/callouts. Headless agent export: `underleaf export` / MCP `export_pdf` (`crates/underleaf-mcp/src/export_pdf.rs`, `apps/desktop/src/export.ts`), serialized by a temp lock file; `scripts/smoke-desktop-app.ts` verifies in CI.
- **Fonts, Mermaid & Terminal**:
  - Bundled catalog in `public/fonts/catalog/`, single source of truth `src/lib/fonts.ts` (`resolveFontFamily`), mirrored in `src/fonts.css`.
  - Mermaid uses [Pele](https://pele.run) synchronously via `packages/document-export/src/mermaid-svg.ts` (`mermaid-fit.ts`, `mermaid-fold-plan.ts`, `mermaid-rows.ts`); CSS vars are baked (`bakePeleVariables`) for inline/img/DOCX/LaTeX parity.
  - Terminal block (`terminal`) renders via `packages/document-export/src/terminal-svg.ts` (shared by editor and PDF).
- **Underleaf Markdown (I/O codec only)**: single Rust parser/serializer in `crates/underleaf-markdown` (WASM in browser via `crates/underleaf-wasm` / `src/lib/markdown-parse.ts`, engine `markdown_parse_paste` in app). Never persisted as document storage. Self-verifying round trip falls back to ```` ```underleaf ```` JSON fences. `crates/underleaf-service` expands `insertMarkdown` / `replaceWithMarkdown` / `replaceText` / `updatePublishing`.
- **Share links**: read-only continuous copies at `underleaf.xyz/s/<id>` (`src/features/shared-view/`). Worker API (`worker/index.ts` → `packages/accounts/src/api.ts`) uses Google OAuth, D1 (`users`, `sessions`, `api_tokens`, `published_shares`), and KV (`SHARE_COPIES`). App, CLI, and MCP go through `crates/underleaf-engine/src/share.rs` (`UNDERLEAF_SHARE_URL` overrides).
- **Command palette, Inline AI, Templates, Chipi & Tour**:
  - Palette (`src/components/command-menu.tsx`, `command-match.ts`): word-prefix matching.
  - Inline AI (`crates/underleaf-agents`, `src/features/inline-ai/`): tool-free one-shot run; table/chart JSON validated and retried once.
  - Templates: starters in `crates/underleaf-editor/assets/local-templates.json`; marketplace folders in `templates/marketplace/<id>/` built by `bun scripts/build-template-catalog.ts` into `public/templates/catalog.json` (fetched every 6h by `crates/underleaf-engine/src/marketplace.rs`).
  - Chipi (`src/features/chipi/`), Welcome (`welcome-flow.tsx`, `welcome-scene.tsx`), Onboarding tour (`src/features/onboarding/quests.ts`, `confetti.ts`).
- **Design system**: read [DESIGN.md](DESIGN.md) before UI changes (preview at `/design`). Use tokens in `src/index.css` (`text-ui`, `font-title`, `surface-floating`, `surface-panel`, `menu-row`, `native-toolbar`, `native-menu`, `shadow-page`). Hugeicons only via `@underleaf/document-export/product-icons`. Accent persisted via `src/lib/app-accent.ts`. Avoid CSS selectors with universal targets or `:has()`/substring classes after sibling combinators (breaks Enter perf).
- **Analytics**: opt-out, anonymous (`crates/underleaf-editor/src/telemetry.rs`, `src/components/analytics-provider.tsx`, `src/lib/analytics-privacy.ts` strips paths/titles/text). Keep `src/features/legal/privacy-content.tsx` in sync.

## Maintainability guardrails

- `.oxlintrc.json` + `scripts/oxlint-underleaf.mjs` run via `bun run check:architecture` across `src`, `packages`, `apps/desktop/src`, and `worker` with `tsrs` type-aware checks (`no-floating-promises`, `await-thenable`), `react`, `react-perf`, `promise`, `correctness`, module size (500 lines), import cycles, boundaries, banned imports, raw `fetch`, and design tokens.
- `scripts/check-bundle-budget.mjs` enforces gzip budgets (shell, initial editor closure, global CSS) on `dist/bundle-stats.json`.
- `scripts/check-repo-rules.mjs` checks `ENGINE_COMMANDS` parity and instruction file paths/scripts/budgets.

## Conventions

- `@/` → `./src/`. `cn()` from `@/lib/utils`. No barrel exports. `crypto.randomUUID()` for IDs. Zod v4.
- Standard UI icons: `className="size-4"`. Dark mode: `.dark` on `<html>`, `localStorage` key `"theme"`, default `"system"`.
- `react-compiler` enabled in Vite (`target: "19"`). Vendored landing demos in `src/vendor/stageshow/`.
- `patchedDependencies` (`patches/`): `drawesome`, `react-dom`, `@platejs/slate` (1,000 undo steps), `slate-react`.
- Stale bundle reload via `vite:preloadError` in `main.tsx`.

## Setup

1. `cp .env.example .env` (Vite vars: PostHog, APP_ENV).

## Testing

- Vitest + jsdom (`src/test/setup.ts`). Discovers `src/**/*.test.{ts,tsx}` and `packages/**/*.test.{ts,tsx}` (`*.adversarial.test.*` beside document code).
- **Memory constraint**: 8 GB M1 Mac — never run multiple `bun run test:run` processes; cap Vitest at ≤2 workers.
- Markdown codec tests are Rust (`cargo test -p underleaf-markdown`); paste tests (`src/editor/markdown-paste.test.ts`) need `bun run build:wasm` first.
- **Key regression tests (don't delete or weaken)**: `e2e/tests/fuzz.spec.ts`, `e2e/tests/stress.spec.ts`, `e2e/tests/assistant.spec.ts`, `crates/underleaf-mcp/tests/agent_stress.rs`, `crates/underleaf-markdown/tests`, `src/lib/plot-expressions.test.ts`, `src/components/ui/chart-preview.test.tsx`, B23 in `src/components/ui/editor-browser-controls.test.tsx`.
- E2E restarts the app every 30 tests (`TESTS_PER_APP` in `e2e/support/app.ts`).
