# Tauri app and Typst engine: plan

Goal: the desktop app on Tauri, documents laid out and printed by Typst, and
as much of the engine in Rust as is worth it. No backward compatibility: old
theme presets, the HTML print path and older documents' exact look can go.
HTML, email and web exports are deleted, not kept switched off.

Evidence for the layout approach: `experiments/typst-wysiwyg/README.md`.
Every line and page break in an editable page comes from Typst; the browser
only draws text and handles typing, and stays matched to Typst's PDF.

## Where things live at the end

| Piece | Language | Where |
|---|---|---|
| Editor UI (React, Plate, panels, dock) | TypeScript | `src/` (unchanged home) |
| Document → Typst conversion, look settings as Typst rules, fonts, layout, line/page positions for the editor, PDF, page-count and overflow checks | Rust | `crates/underleaf-typst` |
| The engine in the browser editor (`underleaf open`) | Rust → WASM, in a Web Worker | `crates/underleaf-typst` (`wasm` feature) |
| The engine in the CLI and MCP | Rust, native, loaded by Bun as an N-API addon | `crates/underleaf-typst` (`node` feature) |
| Desktop app: window, menus, file opening, single instance, window state, Save panel and PDF, updates | Rust (Tauri 2) | `apps/tauri` |
| Local server, files, history, live room, Agent panel, CLI, MCP | TypeScript for now | `packages/*` |

**Why the server stays TypeScript for now.** It's about 15,000 lines that work
and aren't the bottleneck: files, version history, the Yjs room, spawning
Claude/Codex, the MCP tools. Porting it to Rust (axum, `yrs`, an MCP crate)
would make Underleaf one Rust binary, but it's a rewrite with no visible gain
until the engine move is done. Decide after milestone 4.

## Milestones

1. **Tauri shell with the same behaviour as the Electron app** (`apps/tauri`).
   *Built and run on Linux; macOS and Windows not checked yet. See
   `apps/tauri/README.md`.*
   - Starts the installed CLI as the engine.
   - macOS: hidden-inset title bar and traffic lights.
   - Menus, `.uleaf` file associations and import, a single running instance,
     saved window size.
   - Links outside the editor open in the browser; downloads are saved.
   - Updates through the CLI.
   - `window.__UNDERLEAF_APP__` keeps its shape, plus `printDocument`.
2. **Typst engine crate** (`crates/underleaf-typst`).
   *Done for PDF export in the Tauri app. Every block type converts, entry
   blocks included; fonts are embedded (`embedded-fonts` feature); a formula
   Typst cannot typeset prints as LaTeX with a diagnostic. Mermaid, drawings,
   charts and graphs come in as SVG from the page's renderers. The frame
   reader is not wired in yet (milestone 4 needs it).*
   - The frame reader from the spike, plus a converter from the V2 Plate value
     to Typst content.
   - Block types, in order: paragraph, headings, lists, marks and links, code,
     quotes and callouts, tables, images and figures, display and inline math
     (LaTeX → Typst), footnotes, columns, table of contents, cross-references
     and citations, Mermaid and charts as SVG, cover page, title block, entry
     blocks, header and footer, watermark.
   - Look settings become Typst `set`/`show` rules.
   - The PDF comes from `typst-pdf`. Tauri's Save panel writes it.
3. **CLI and MCP on the Typst engine.**
   *Done. `render`, `export`, `preview` and `check` go through the
   `crates/underleaf-typst-node` addon; overflow and page counts come from the
   frames; Playwright, `print-pdf.ts`, `paginate.ts` and the Chromium download
   are gone from the CLI. Paged.js stays only for the web editor's print
   preview until milestone 4.*
   - `render`, `export`, `preview` and `check` go through the addon.
   - `layout-overflow-*` and page counts come from frames.
   - Delete `print-pdf.ts`, `paginate.ts`, Playwright, the Paged.js bundle and
     `playwright-roles.ts`.
4. **Editor page view from Typst.**
   - Line breaks and block positions come from the engine (native Tauri
     commands; the WASM worker was tried, reached 20 MB after size tuning and
     was dropped when the product became app-only) instead of `pagination.ts` measuring the
     DOM.
   - Export uses the engine's PDF.
   - ~~Delete `renderPrintHtml` and `print-view.ts`.~~ Done. (`sheet-css.ts` stays: it styles the page view.)
5. **Remove the old pieces.**
   - The Electron app (`apps/desktop`, `scripts/build-desktop-app.ts`).
   - The release workflow's Electron jobs move to Tauri bundles.

Done at any point (no dependencies):
- ~~Delete the HTML, email and web exports.~~ Done.
- ~~Delete legacy theme presets and migrations.~~ Done.

## Per-platform notes

- **Webviews:** WKWebView (macOS), WebView2/Chromium (Windows), WebKitGTK
  (Linux). The spike measured Chromium only. Milestone 4 repeats its
  line-break and width checks in WebKit (Playwright's WebKit, and Tauri on
  Linux) before relying on it.
- **Fonts:** Typst gets the catalog's font files; the page loads the same
  files. Variable fonts need `font-variation-settings: "opsz" <size in pt>`
  to match Typst.
- **Signing:** macOS stays ad-hoc signed (no Apple account). Tauri's updater
  checks its own signature (a key in CI secrets) as well as `SHA256SUMS`.
