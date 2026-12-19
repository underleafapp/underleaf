# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` (imported above) is the main reference for the stack, commands, architecture and conventions. Keep it as the single source of truth and update it rather than duplicating its content here. The notes below cover what it leaves out.

## Running one test

- One file: `bunx vitest run path/to/file.test.ts`. Filter by name with `-t "name"`.
- One tier only: `bunx vitest run --config vitest.tiers.config.ts --project <unit|unit-packages|contract|adversarial|integration|integration-node> path/to/file.test.ts`.
- A test file's tier comes from its suffix (`.contract.test`, `.adversarial.test`, `-integration.test`; anything else under `src/` or `packages/` is unit).
- The paste tests run the Rust Markdown parser as WebAssembly: `bun run build:wasm` once (needs `rustup target add wasm32-unknown-unknown`).
- Keep Vitest at two workers or fewer (the dev machine has 8 GB). The tier config reads `VITEST_MAX_WORKERS` (default 2); CI raises it and splits the tiers with `--shard`, packing files by the run times in `scripts/test-durations.json` (`scripts/vitest-shard-sequencer.mjs`). After adding slow tests, refresh it with `bun scripts/update-test-durations.mjs`; a file it doesn't list counts as a median one.

## Workspace packages (`packages/*`)

Bun workspaces with no per-package scripts; all commands run from the repo root. They are the page's TypeScript only; the engine is Rust.

- `contracts`: runtime-neutral Zod schemas and error codes shared by the page.
- `document-core`: pure document model and operations (authoring, numbering, bibliography, drawing shapes).
- `accounts`: the website's API for Google sign-in and share links (the site's Worker, `worker/index.ts`, hands requests to it); tested against SQLite with `node:sqlite` (Node 22.5+).
- `document-export`: the print stylesheet, figure drawings (charts, plots, Mermaid, terminal), paste heuristics and the chat renderer. The Underleaf Markdown codec itself is Rust only (`underleaf-markdown`; WebAssembly in the browser editor).

## The engine (`crates/*`, Rust)

Files, history, agents and MCP are Rust, in the root Cargo workspace (`cargo test --workspace`). Each crate was checked against fixtures recorded from the former TypeScript engine (`tests/gen-*.ts` write JSON, the Rust tests replay it byte for byte; the generators import the deleted `packages/{runtime-node,application-core,...}`, so regenerate from a checkout before that removal).

| Crate | What it holds |
|---|---|
| `underleaf-document` | V2 document, validation, operations, numbering, references, BibTeX, themes |
| `underleaf-store` | Atomic writes, locks, history (`.<name>.history/`), library, `.uleaf` zip, trash, uploads |
| `underleaf-markdown` | The Underleaf Markdown codec (compact read, insert/replace Markdown) |
| `underleaf-check` | The compile-free check (`document_check`) |
| `underleaf-service` | The operation service (apply, read, lifecycle, history) behind the MCP tools |
| `underleaf-editor` | What the app's editor commands use: open, save with three-way merge, versions, telemetry choice, library |
| `underleaf-agents` | Claude, Codex and Antigravity (ACP) hosts, setup, inline AI |
| `underleaf-engine` | The app's helper process: `underleaf-mcp engine` answers the window's commands as JSON lines on stdin/stdout |
| `underleaf-wasm` | The browser editor's copy of the Rust code as WebAssembly with no JS glue (`parse_paste` for now; `src/lib/markdown-parse.ts` loads it). Built by `bun run build:wasm` (profile `wasm`, `.cargo/config.toml` gives getrandom the page's crypto) |
| `underleaf-mcp` | One program, `crates/underleaf-mcp/src/cli.rs`, built as two binaries that behave the same: the MCP server on rmcp (`underleaf-mcp` with no command), the app's engine (`engine`) and the command line (`underleaf`, or `underleaf-mcp <command>`: `mcp serve`, `tool`, `read`, `check`, `export`, which prints a PDF through the desktop app run headless (see AGENTS.md, Exports), `open`, the editor served to any browser (AGENTS.md, Editor in any browser), and `login`/`share`, share links (AGENTS.md, Continuous view and share links)) |

The MCP tool list is the recorded one in `crates/underleaf-mcp/assets/tools.json` (`underleaf_read`, `underleaf_apply`, ...); add capabilities as actions. Word, HTML and PDF import (`underleaf_import`) is not ported.

## Editor in any browser (`underleaf open`)

`crates/underleaf-mcp/src/editor_server.rs` serves the built pages on 127.0.0.1 (its own small HTTP/1.1 loop, `http.rs`) for one or more documents: `underleaf open <file>` from a terminal, or the MCP action `underleaf_document` `open`, which returns `editorUrl` and serves from the MCP process. `build.rs` packs `dist/` (app.html, assets, fonts, templates; about 7 MB) into both binaries; `UNDERLEAF_PAGES` points at a built folder instead, and a build without `dist/` asks for it. The page gets `__UNDERLEAF_LOCAL__.served` and `src/lib/served-app.ts` (imported first by `main.tsx`) gives it `window.__UNDERLEAF_APP__` with `editor`, `markdown` and `pdf` only, sent as `POST /api/call/<cmd>` to `underleaf_engine::dispatch`; file changes come by long-polling `/api/events` (the engine's events go there through `set_event_sink`). The address carries a key, kept in a cookie; requests need it, a Host of this server and no foreign Origin, and only the editor's commands for the opened documents are answered. **Lasting addresses** (`editor_lasting.rs`): the key is kept in the state folder (`editor-key`) and so are the port and the documents served on it (editor-server.json, for a week), so the next server listens on the same port and serves them again. A port held by another Underleaf server with the same key is taken over (`POST /api/handoff`, key in the header, no Origin): the old one answers with its documents, stops listening and closes its connections (`http::serve_until`), the new one serves them all; `underleaf open` exits when its port is taken. A port held by anything else is left alone and another is kept instead. An MCP server that ends (stdin closed, SIGTERM/SIGINT/SIGHUP) while a page asked something in the last minute hands its port to a detached `underleaf-mcp editor-linger --port <n>`, which serves until no page has asked for 3 minutes (24 hours at most). The page (`served-app.ts`) keeps every command waiting while the server is away, asks `/api/hello` until a server answers with its documents, reads the files again (`editor_open`, which also restarts the watch) and resends; `ServedConnectionNotice` says Reconnecting meanwhile. Events carry the server's `instance` so a page that meets a new server starts counting again. Served pages have no Agent tab and no tour offer; Download prints through the app (`export_pdf::print_value`) and the browser downloads it. Tests: `e2e/tests/served.spec.ts` (a plain Chromium; `E2E_CHROMIUM` names one).

## Distribution

The desktop app is the product: Electron (`apps/desktop`), which ships its own Chromium, with the pages (`dist`) inside and the Rust engine (`underleaf-mcp`) beside the executable. `bun scripts/build-desktop-app.ts` (`bun run build:desktop`) builds the pages, the engine and the main process, packs them with `@electron/packager` and archives `underleaf-desktop-<os>-<cpu>.tar.gz` (`.zip` on Windows). The release layout is the one the old Tauri app used (macOS `Underleaf.app/Contents/MacOS/Underleaf`, Linux `Underleaf/underleaf-desktop`, Windows `Underleaf/Underleaf.exe`, `underleaf-mcp` beside it), so earlier installs update onto it. The command line is the app's own `underleaf-mcp` (one program, see the crates table): Settings > General > Command line links `~/.underleaf/bin/underleaf` to it and adds that folder to the PATH (copied on Windows), the install script links it instead of downloading the CLI when it installs the app, and at each start the app re-points a command line already there at itself (`apps/desktop/src/command-line.ts`), so the CLI updates with the app. The standalone `underleaf-cli-*` download is for people without the app. Releases: push a tag `vX.Y.Z` (or dispatch `release.yml` with `dry_run` false) and `.github/workflows/release.yml` builds, smoke-tests and publishes the GitHub release with `underleaf-desktop-*`, `underleaf-cli-<os>-<cpu>[.exe]` and `SHA256SUMS`. There is no npm package. The install scripts (`public/install.sh`, `public/install.ps1`) and the app's updater (`apps/desktop/src/updater.ts`, every 6 hours, `UNDERLEAF_NO_AUTO_UPDATE=1` turns it off; it stages the new version and swaps it in when the app quits) read the latest release. macOS binaries are ad-hoc signed only, with no notarization. Gatekeeper only checks quarantined files, and only browsers and mail set the quarantine flag, so ship through installs that never set it: the install script (curl) and the app's updater.

## Desktop app (`apps/desktop`)

- `apps/desktop/src/main.ts`: windows (launcher, one per document, Settings), menus (`menu.ts`), the `underleaf://localhost` scheme that serves the pages and a document's own files (`protocol.ts`), and the command dispatcher: most commands go to the engine (`engine.ts`), a few are the shell's own (dialogs, windows, PDFs).
- `apps/desktop/src/preload.ts` gives the page `window.__UNDERLEAF_APP__` (`src/lib/desktop-app.ts`), the same API the Tauri app had.
- PDFs (`apps/desktop/src/print.ts`): a hidden window opens the document with `?print=<token>`; the page lays itself out as in the editor (`src/lib/print-mode.ts`: no desk, read only, one clipped box per page) and Chromium prints it. What you see in the editor is what prints. `UNDERLEAF_SAVE_DIR` saves without a dialog (tests).
- System integrations: documents open at quit reopen at start (`session.ts`); a `.underleaf` file from Finder, Explorer or a file manager opens in place, a `.uleaf` is imported; recent documents go to macOS's list and the Windows Jump List (`recent.ts`); the system accent and highlight colors reach pages live as `system-colors` (`system-colors.ts`, Linux through the desktop portal); a badge, bounce or flashing taskbar button and a notification when an agent waits or finishes while the app is in the background (`attention.ts`); macOS document windows are tabs (`tabbingIdentifier`), with Share in File and the text menu, Handoff and the proxy icon; Windows draws its caption buttons over the header (Window Controls Overlay, so Snap Layouts work; `html.win-app`, Alt or the header's menu button opens the app menu); `file-types.ts` registers file types, the Linux desktop file and MIME types, and on Windows the thumbnail handler and the Start menu shortcut's AppUserModelID at each start of an installed app. Native code: `apps/desktop/native/macos` (Quick Look preview and thumbnail extensions, Spotlight importer; built and signed by `scripts/build-macos-extensions.ts`) and `apps/desktop/native/windows` (Explorer thumbnails, `scripts/build-windows-thumbnails.ts`, MSVC). CI checks them with `scripts/check-native-integrations.ts`; Linux's in `e2e/tests/native.spec.ts`.
- Environment: `UNDERLEAF_PAGES` (pages folder), `UNDERLEAF_ENGINE` (engine binary), `UNDERLEAF_USER_DATA`, `UNDERLEAF_OPEN` (open this document at start), `UNDERLEAF_NO_RESTORE`, `UNDERLEAF_REGISTER_FILE_TYPES=1` / `UNDERLEAF_NO_REGISTER=1` (register file types from source, or never), `UNDERLEAF_TITLEBAR_OVERLAY=1` (the Windows title bar on Linux, for tests), `UNDERLEAF_LINUX_ACCENT` (a fixed accent instead of the portal's).

## End-to-end tests (`e2e/`)

Playwright drives the real app (Electron, `dist`, `target/debug/underleaf-mcp`): `bun run build && cargo build -p underleaf-mcp && bun apps/desktop/build.ts`, then `cd e2e && xvfb-run -a -s "-screen 0 1920x1080x24" bunx playwright test` (no xvfb on macOS). One app per worker; each test writes its document and opens it. Specs: every slash menu item, typing/Enter/Backspace/undo in every text block, arrows, clicks, selection, shortcuts, drag, copy/paste, PDF pages, and fuzzing (random keys, rapid undo, huge and hostile pastes) that must keep the document valid.

## Running the app from source

`bun run build`, `cargo build -p underleaf-mcp`, then `bun run app` (builds `apps/desktop` and starts Electron on it). `bun run dev` serves only the public website. Drive the headless engine without the app: `cargo run -p underleaf-mcp --bin underleaf -- check paper.uleaf`. To export from source, point `UNDERLEAF_APP` at a script that runs `electron apps/desktop "$@"` (after `bun run build` and `bun apps/desktop/build.ts`).
