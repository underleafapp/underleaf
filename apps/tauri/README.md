# Underleaf desktop app (Tauri)

The desktop app in Rust (Tauri 2). It replaces the Electron app in
`apps/desktop` and behaves the same way: one window around the engine, which
is the installed `underleaf` CLI running `open --root <library> --no-launch`.
The plan it belongs to is `docs/tauri-typst-plan.md`.

| File | What it does |
|---|---|
| `src-tauri/src/lib.rs` | Window, page bridge (`window.__UNDERLEAF_APP__`), links, downloads, menus, file opening, update timer |
| `src-tauri/src/engine.rs` | Finds the CLI (`UNDERLEAF_ENGINE`, `~/.underleaf/bin`, login-shell PATH) and starts it |
| `src-tauri/src/documents.rs` | `.uleaf` arguments and import through `POST /api/local/import` |
| `src-tauri/src/menu.rs` | The menu bar |
| `src-tauri/src/print.rs` | PDF export: the document laid out by `crates/underleaf-typst` (fonts embedded), then the Save panel |
| `src-tauri/src/updater.rs` | `underleaf update`, then the app archive from the GitHub release, checked against `SHA256SUMS` |
| `static/index.html` | The "Opening Underleaf…" page shown until the engine serves |

The Open browser (`src/features/local/local-launcher.tsx`) is a small fixed `launcher` window; each document opens in its own resizable `editor` window through the page's `openEditor` (`open_editor` in `lib.rs`). Closing the last editor brings the launcher back; New Document (Cmd+N) skips it.

The page may call four commands, `set_title`, `set_window_mode`, `restart_to_update` and
`print_document` (`capabilities/default.json`, limited to `http://127.0.0.1`
and `localhost`). Export calls `printDocument` with the document and its
figures (Mermaid, drawings, charts and graphs as SVG, built by the page's own
renderers in `src/editor/export/print/typst-request.ts`); the app lays it out
with Typst and asks where to save the PDF. No Chromium print is involved.

## Build and run

Linux needs WebKitGTK:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libsoup-3.0-dev
```

From the repo root, after `bun run build` (the engine serves `dist/`):

```bash
cargo build -p underleaf-app
```

Run it against the source engine with its own library:

```bash
printf '#!/bin/sh\nexec bun %s/packages/cli/src/bin.ts "$@"\n' "$PWD" > /tmp/underleaf-engine && chmod +x /tmp/underleaf-engine
```

```bash
UNDERLEAF_ENGINE=/tmp/underleaf-engine UNDERLEAF_USER_DATA=/tmp/underleaf-app ./target/debug/underleaf-app
```

`cargo test -p underleaf-app` runs the Rust tests. Installers come from
`bunx @tauri-apps/cli@2.13.0 build` in `apps/tauri/src-tauri` (not yet in the
release workflow).

## Checked on Linux (Xvfb)

The engine starts and the home screen loads; File > New Document (Ctrl+N)
creates and opens a document; typing saves to the library; launching the app
again with a `.uleaf` path imports it into the running window; All Documents
(Ctrl+Shift+D) returns home; closing the window stops the engine. Not yet
checked: macOS (title bar inset, traffic lights, Finder open), Windows, the
updater against a real release, downloads.
