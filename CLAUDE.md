# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` (imported above) is the main reference for the stack, commands, architecture and conventions. Keep it as the single source of truth and update it rather than duplicating its content here. The notes below cover what it leaves out.

## Running one test

- One file: `bunx vitest run path/to/file.test.ts`. Filter by name with `-t "name"`.
- One tier only: `bunx vitest run --config vitest.tiers.config.ts --project <unit|unit-packages|contract|adversarial|pipeline|integration|integration-node> path/to/file.test.ts`.
- A new test file must match a tier in `TEST_TIERS.md` by its suffix (`.contract.test`, `.adversarial.test`, `-integration.test`, ...), or `scripts/check-test-tiers.mjs` rejects it. New pipeline tests also go in `vitest.pipeline.config.ts`.
- Keep Vitest at two workers or fewer (the dev machine has 8 GB). The tier config reads `VITEST_MAX_WORKERS` (default 2); CI raises it and splits the tiers with `--shard`, packing files by the run times in `scripts/test-durations.json` (`scripts/vitest-shard-sequencer.mjs`). After adding slow tests, refresh it with `bun scripts/update-test-durations.mjs`; a file it doesn't list counts as a median one.

## Workspace packages (`packages/*`)

Bun workspaces with no per-package scripts; all commands run from the repo root.

- `contracts`: runtime-neutral Zod schemas and error codes shared by every layer.
- `document-core`: pure document model and operations (authoring, numbering, bibliography, drawing shapes).
- `document-export`: headless Plate kit, the Underleaf Markdown codec, the print renderer (`src/print/`) and chart serialization (plus DOCX and LaTeX serializers that are switched off; see AGENTS.md).
- `application-core`: operation services and ports that `runtime-node` wires up.
- `live-room`: the in-process Yjs room between a file and its editor tabs.
- `runtime-node`: the Node runtime behind the CLI and MCP (local files, history, render, the `underleaf open` server with the home screen, Agent panel, inline AI and telemetry settings).
- `cli`: the `underleaf` command. Run from source with `bun packages/cli/src/bin.ts <command>` (e.g. `... mcp serve --root ./project`). Per-command help text and examples live in `packages/cli/src/help-commands.ts` (option wording in `help.ts`); the `underleaf guide` manual lives in `guide.ts` and `guide-reference.ts`. After changing the guide, run `bun scripts/generate-cli-guide.ts` to refresh `docs/underleaf-cli-guide.md` (a test checks they match).
- `mcp-server`: the MCP tool definitions (`src/tools/`). The tool list must stay under the token budget enforced by `tool-budget.test.ts`.

Dependency direction runs `src/contracts` → domain/editor services → runtime adapters → UI/routes (`docs/architecture-boundaries.md`). `bun run check:architecture` enforces it.

## CLI distribution

- `bun run build:cli-binary` builds a single executable with the web editor and the Typst addon embedded; `bun run smoke:cli-binary` smoke-tests it. `bun run dist:cli` builds the tarball package.
- Releases go through `.github/workflows/cli-release.yml`, which publishes per-platform npm packages and then `underleaf`. Before npm, it publishes the desktop app as a GitHub release `cli-v<version>` with `SHA256SUMS`: `underleaf-desktop-<os>-<cpu>.tar.gz` (`.zip` on Windows), built on each platform's runner by `bun scripts/build-desktop-app.ts` (`bun run build:desktop`). The app (`apps/desktop`, Electron; main process and preload bundled by Bun) is a window with no engine of its own: it runs the installed CLI (`~/.underleaf/bin/underleaf`, else `underleaf` on the login PATH) as `open --root <userData>/Documents` (macOS: `~/Library/Application Support/Underleaf/Documents`), and the page reaches it through `window.__UNDERLEAF_APP__` (`apps/desktop/src/preload.ts`, read by `src/lib/desktop-app.ts`). macOS gets a hidden-inset title bar (`html.mac-app`, `data-app-drag` regions); Windows and Linux keep the system frame. The install scripts download the app: `~/Applications/Underleaf.app` (copied with `ditto`, registered with Launch Services), `~/.local/share/underleaf/Underleaf` with a `.desktop` entry on a Linux desktop, `%LOCALAPPDATA%\Programs\Underleaf` with a Start menu entry on Windows (`UNDERLEAF_NO_APP=1` skips it). **Auto update** (`apps/desktop/src/updater.ts`): every 6 hours the app compares `underleaf@latest` on npm with its version, runs the CLI's own `underleaf update`, downloads its archive from the release, checks it against `SHA256SUMS`, and swaps itself in (at once on macOS and Linux, on quit on Windows); File/Help offer "Check for Updates" and "Restart to Update". `UNDERLEAF_NO_AUTO_UPDATE=1` turns it off. `bun run build:desktop -- --install` builds and installs one locally; add `--engine <executable>` to bundle a development engine. To try a build against source, launch the app binary with `UNDERLEAF_ENGINE=<script that runs bun packages/cli/src/bin.ts>` and `UNDERLEAF_USER_DATA=<scratch folder>` (a separate library). macOS binaries are ad-hoc signed only, with no notarization (no paid Apple account). Gatekeeper only checks quarantined files, and only browsers and mail set the quarantine flag, so ship through installs that never set it: npm, the install script (curl), the app's updater (Node downloads), a Homebrew formula. A browser-downloaded `.dmg` or zip shows the "cannot be verified" block.

## Tauri app (`apps/tauri`)

The Rust replacement for the Electron app, in the root Cargo workspace (`cargo build -p underleaf-app`, `cargo test -p underleaf-app`). It works the same way: it starts the installed CLI as the engine and shows its pages. Build, run and what has been checked: `apps/tauri/README.md`. The plan for it and the Typst engine: `docs/tauri-typst-plan.md`.

## Typst engine (`crates/underleaf-typst`)

Converts a V2 document (Plate value plus publishing settings) to Typst source and lays it out in-process with Typst 0.15 (`layout`, then `pdf`). `convert.rs` holds the converter (text goes in as string literals, so typed text is never read as markup; every block gets a `<b-{id}>` label), `entry.rs` the record blocks, `theme.rs` the look presets and tokens, `world.rs` the Typst `World` (no disk or network while compiling). LaTeX math goes through tex2typst-rs. Figures that need a JS renderer (Mermaid, drawings, charts, graphs) are passed in as SVG in `Resources.figures`. Try it: `cargo run -p underleaf-typst --bin underleaf-typst -- crates/underleaf-typst/samples/paper.underleaf -o out.pdf --typ out.typ` (prints diagnostics as JSON). Tests: `cargo test -p underleaf-typst`. The Tauri app uses it with fonts embedded for PDF export (`apps/tauri/src-tauri/src/print.rs`). The CLI and MCP load it as a Node addon, `crates/underleaf-typst-node` (napi-rs), through `packages/runtime-node/src/render/typst-engine.ts`: `bun run build:typst` builds it (release), and the loader also finds a debug build in `target/debug`, the copy in a Node release (`lib/native/`), the copy the single-file binary extracts, or `UNDERLEAF_TYPST_ADDON`. Render and integration tests need it built. `inspect.rs` reads overflow and page images from the laid-out pages. `cargo` lives in `~/.cargo/bin`; the dev machine is short on disk, so the workspace dev profile keeps debug info small.

## Known failures already on the branch

Before treating these as regressions from your change, check whether they were failing already:
- `bun run check:architecture` flags module sizes in `block-draggable.tsx`, `block-menu.tsx`, `inline-combobox.tsx` and `table-node.tsx`.

## Running the app from source

`bun run build`, then `bun packages/cli/src/bin.ts open --root <folder>` (or `--target file:<doc>.underleaf`). Set `UNDERLEAF_CONFIG_DIR` to a scratch folder to keep test runs out of your own telemetry settings. `bun run dev` serves only the public website; the editor's `/api` routes come from the CLI.
