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

Bun workspaces with no per-package scripts; all commands run from the repo root. They are the page's TypeScript only; the engine is Rust.

- `contracts`: runtime-neutral Zod schemas and error codes shared by the page.
- `document-core`: pure document model and operations (authoring, numbering, bibliography, drawing shapes).
- `document-export`: headless Plate kit, the Underleaf Markdown codec (the page's paste and read path), the print renderer and chart serialization.

## The engine (`crates/*`, Rust)

Everything that is not the page is Rust, in the root Cargo workspace (`cargo test --workspace`). Each crate was checked against fixtures recorded from the former TypeScript engine (`tests/gen-*.ts` write JSON, the Rust tests replay it byte for byte; the generators import the deleted `packages/{runtime-node,application-core,...}`, so regenerate from a checkout before that removal). The plan and status: `docs/rust-rewrite-plan.md`.

| Crate | What it holds |
|---|---|
| `underleaf-document` | V2 document, validation, operations, numbering, references, BibTeX, themes |
| `underleaf-store` | Atomic writes, locks, history (`.<name>.history/`), library, `.uleaf` zip, trash, uploads |
| `underleaf-markdown` | The Underleaf Markdown codec (compact read, insert/replace Markdown) |
| `underleaf-check` | The compile-free check (`document_check`) |
| `underleaf-service` | The operation service (apply, read, lifecycle, history) behind the MCP tools |
| `underleaf-editor` | What the app's editor commands use: open, save with three-way merge, versions, telemetry choice, library |
| `underleaf-agents` | Claude, Codex and Antigravity (ACP) hosts, setup, inline AI, MCP connect |
| `underleaf-render` | Print: figures (Mermaid, charts, plots, drawings as SVG), media, PDF and PNG |
| `underleaf-typst` | Document to Typst source and layout (below) |
| `underleaf-mcp` | The MCP server on rmcp (binary `underleaf-mcp`) and the command line (binary `underleaf`: `mcp serve`, `tool`, `read`, `check`, `render`), plus the format-spec check |

The MCP tool list is the recorded one in `crates/underleaf-mcp/assets/tools.json` (`underleaf_read`, `underleaf_apply`, ...); add capabilities as actions. Word, HTML and PDF import (`underleaf_import`) is not ported.

## Distribution

The desktop app is the product. `bun scripts/build-desktop-app.ts` (`bun run build:desktop`) builds the pages, then the app (`apps/tauri`) with the pages embedded, and bundles `underleaf-mcp` beside it (macOS: `Underleaf.app/Contents/MacOS/`). The `underleaf` command line comes from the same build but is not put inside the app (the app executable is `Underleaf`, and macOS and Windows ignore case). Releases: push a tag `vX.Y.Z` and `.github/workflows/release.yml` builds, smoke-tests and publishes the GitHub release `vX.Y.Z` with `underleaf-desktop-<os>-<cpu>.tar.gz` (`.zip` on Windows), `underleaf-cli-<os>-<cpu>[.exe]` and `SHA256SUMS`. There is no npm package. The install scripts (`public/install.sh`, `public/install.ps1`) and the app's updater (`apps/tauri/src-tauri/src/updater.rs`, every 6 hours, `UNDERLEAF_NO_AUTO_UPDATE=1` turns it off) read the latest release. macOS binaries are ad-hoc signed only, with no notarization. Gatekeeper only checks quarantined files, and only browsers and mail set the quarantine flag, so ship through installs that never set it: the install script (curl) and the app's updater. A browser-downloaded zip shows the "cannot be verified" block.

## Tauri app (`apps/tauri`)

See `apps/tauri/README.md`. The page reaches the engine through `window.__UNDERLEAF_APP__` (`src/lib/desktop-app.ts`); the editor lays pages out with the in-process Typst engine.

## Typst engine (`crates/underleaf-typst`)

Converts a V2 document (Plate value plus publishing settings) to Typst source and lays it out in-process with Typst 0.15 (`layout`, then `pdf`). `convert.rs` holds the converter (text goes in as string literals, so typed text is never read as markup; every block gets a `<b-{id}>` label), `entry.rs` the record blocks, `theme.rs` the look presets and tokens, `world.rs` the Typst `World` (no disk or network while compiling). LaTeX math goes through tex2typst-rs. Figures that need a drawing (Mermaid, drawings, charts, graphs) are passed in as SVG in `Resources.figures`, built by `underleaf-render`. Try it: `cargo run -p underleaf-typst --bin underleaf-typst -- crates/underleaf-typst/samples/paper.underleaf -o out.pdf --typ out.typ` (prints diagnostics as JSON). Tests: `cargo test -p underleaf-typst`. `inspect.rs` reads overflow and page images from the laid-out pages. `cargo` lives in `~/.cargo/bin`; the dev machine is short on disk, so the workspace dev profile keeps debug info small.

## Known failures already on the branch

Before treating these as regressions from your change, check whether they were failing already:
- `bun run check:architecture` flags module sizes in `block-draggable.tsx`, `block-menu.tsx`, `inline-combobox.tsx` and `table-node.tsx`.

## Running the app from source

`bun run build`, then `cargo build -p underleaf-app --features custom-protocol` with `TAURI_CONFIG='{"build":{"frontendDist":"<repo>/dist"}}'` (see `apps/tauri/README.md`). `bun run dev` serves only the public website. Drive the headless engine without the app: `cargo run -p underleaf-mcp --bin underleaf -- check paper.uleaf`.
