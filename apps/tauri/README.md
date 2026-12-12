# Underleaf desktop app (Tauri)

The whole product in one Rust program (Tauri 2): the window, the files, history, agents, MCP,
the Markdown codec and the Typst engine. There is no CLI to start and no local web server. The
pages are embedded in the binary and served from the `underleaf://localhost` scheme
(`http://underleaf.localhost` on Windows) with `window.__UNDERLEAF_LOCAL__` injected. The page
talks to the engine through Tauri commands and events (`window.__UNDERLEAF_APP__`, read by
`src/lib/desktop-app.ts`). The plan is `docs/rust-rewrite-plan.md`.

| File | What it does |
|---|---|
| `src-tauri/src/lib.rs` | Window, page bridge, links, downloads, file opening, update timer, the command list |
| `src-tauri/src/pages.rs` | The embedded pages: SPA fallback, `<name>.assets` images from open documents |
| `src-tauri/src/editor.rs` | `editor_*` commands: open, save (three-way merge by block), versions, uploads, file-change events |
| `src-tauri/src/library.rs`, `documents.rs`, `locations.rs` | The library (list, create, trash, import `.uleaf`), `.uleaf` arguments, folders |
| `src-tauri/src/agents.rs` | Claude, Codex and Antigravity runs (streamed), setup and sign-in, inline AI |
| `src-tauri/src/mcp.rs` | Connect or disconnect an agent to `underleaf-mcp`, which ships beside the app |
| `src-tauri/src/typst.rs`, `print.rs` | In-process page layout for the editor, PDF export and the Save panel |
| `src-tauri/src/menu.rs` | The menu bar |
| `crates/underleaf-updater` (shared with the native app) | The latest GitHub release `v<version>`: download the app archive, check it against `SHA256SUMS`, swap it in |

Every app command needs an `allow-*` permission: add it to `build.rs` and
`capabilities/default.json` when you add a command.

## Build and run

Linux needs WebKitGTK:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libsoup-3.0-dev
```

From the repo root:

```bash
bun run build:desktop            # vite build, then a release build of the app plus underleaf-mcp and underleaf
bun run build:desktop -- --install
cargo test --workspace
```

For a quick debug run after `bun run build`:
`TAURI_CONFIG='{"build":{"frontendDist":"'$PWD'/dist"}}' cargo build -p underleaf-app --features custom-protocol`.
`UNDERLEAF_USER_DATA=<folder>` gives a run its own library.

`scripts/smoke-desktop-app.ts` launches a built app and asks the `underleaf-mcp` beside it to
initialize; CI runs it on every platform (`.github/workflows/desktop.yml`).
