# Handoff: milestones 4 and 5 (editor page view from Typst, Electron removed)

Branch `typst-wysiwyg-spike`. Milestones 1–3 are committed (Typst engine crate,
Tauri PDF export, CLI/MCP rendering through the Node addon). This commit is
**work in progress**: it typechecked (`tsc --noEmit -p tsconfig.json`) and the
page-view, export dialog and editor-kit tests passed, but the WASM engine has
never finished building and nothing below has been run in a browser.

## What is in this commit

### Engine (Rust)
- `crates/underleaf-typst`: `Session` (lib.rs) keeps Typst's `World` between
  layouts (`comemo::evict(10)` after each); `Resources` holds images and
  figures as shared `Bytes` (`add_image`, `add_figure`); the converter records
  `TextSpan`s so glyphs map back to block id + UTF-16 offset;
  `inspect::page_map` returns every block's page/top and every top-level text
  block's lines (`start`, `page`, `top`, `baseline`, `bottom`, `hyphen`).
  `cargo test -p underleaf-typst` passed (10 tests) before this session's
  last edits.
- `crates/underleaf-typst-wasm` (new): wasm-bindgen `Engine` with `addFont`,
  `setImage`, `setFigure`, `removeFigure`, `layout(json) -> page map JSON`,
  `pdf()`, `pagePng(page, ppi)`. `cargo check` was clean.
- `apps/tauri`: `custom-protocol` feature added; `print.rs` updated for the new
  `Resources` API (**not compiled since**; may have an unused `HashMap` import).

### Editor (TypeScript)
- `src/features/typst/`: `protocol.ts` (worker messages), `typst.worker.ts`
  (loads the WASM + whole font catalog, coalesces layouts: newest wins),
  `typst-engine.ts` (one worker per tab; images sent once by key
  `ul-img:<nodeId>`, figures sent as deltas, reference checks only),
  `typst-layout.ts` (`useEngineLayout` sends after each edit — keyed on
  `editor.children`, so caret moves never relayout — and keeps a per-editor
  store; `freshBlock` only trusts blocks whose node object is unchanged),
  `typst-wasm.d.ts` (module `underleaf-typst-wasm`).
- `vite.config.ts`: `typstWasmPlugin` resolves `underleaf-typst-wasm` to
  `crates/underleaf-typst-wasm/pkg` (worker plugins), or a stub that throws
  (then the page view falls back to DOM pagination);
  `UNDERLEAF_REQUIRE_TYPST_WASM=1` makes a missing build an error.
- `src/features/page-view/pagination.ts`: `paginate(..., hints)` follows the
  engine's page for each block and breaks paragraphs after the engine's lines
  (only when the screen has the same line count). Tests added.
- `use-page-layout.ts`: `engineHints` (only blocks before the first edited one),
  re-runs when the engine answers, `applyWordSpacing` per justified line.
- `src/components/editor/plugins/typst-lines-kit.tsx` (feature `typst-lines`):
  decorations put the PDF's line breaks on the page (`ulBreak` → `::before
  "\A"`, `ulHyphen` → `::after "-"`, `ulLine` → `word-spacing:
  var(--ul-ws-N)`); CSS in `sheet-css.ts` makes such blocks `white-space: pre`.
- Export: `src/editor/export/print/print-document.ts` (`savePdf`: Tauri native,
  else engine PDF download; `previewFirstPage`: engine PNG). Export dialog
  shows an `<img>` thumbnail and "Save PDF". Deleted `print-view.ts` (+test),
  `paged-bundle.ts`, `print-frame.tsx`, `paginate-pass.ts`, `pagedjs`.

### Milestone 5 (Electron removed)
- Deleted `apps/desktop`; removed `electron`, `@electron/fuses`,
  `@electron/packager`; typecheck script no longer checks `apps/desktop`.
- `scripts/build-desktop-app.ts` now builds Tauri (`cargo build --release -p
  underleaf-app --features custom-protocol`, version via `TAURI_CONFIG`) and
  lays out the same archives the install scripts and updater expect
  (`Underleaf.app/Contents/MacOS/Underleaf`, `Underleaf/underleaf-desktop` +
  `resources/icon.png`, `Underleaf/Underleaf.exe`). Hand-written Info.plist.
- `scripts/smoke-desktop-app.ts`: no CDP in WebKit; checks the app makes its
  library and its engine serves the home screen.
- Workflows (`desktop.yml`, `cli-release.yml`, `web.yml`) install Rust with
  `wasm32-unknown-unknown`, `wasm-bindgen-cli 0.2.130`, WebKitGTK on Linux,
  and run `bun run build:typst-wasm` before `bun run build`.
- `public/install.sh`: dropped Electron's `--no-sandbox`, warns if WebKitGTK
  4.1 is missing.

## Next steps, in order

1. `cargo check -p underleaf-typst -p underleaf-typst-node -p underleaf-app`;
   `cargo test -p underleaf-typst`.
2. `rustup target add wasm32-unknown-unknown`,
   `cargo install wasm-bindgen-cli --version 0.2.130`, then
   `bun run build:typst-wasm`. Check the size: Cloudflare Pages caps files at
   25 MiB, so if it is larger, try `opt-level = "s"` for the wasm crate
   (profile override) and `wasm-opt -Oz`.
3. `bun run typecheck`, `bun run test:run`, `bun run check:architecture`,
   `bun run build`.
4. Run the app (`bun packages/cli/src/bin.ts open --root <folder>`) and check
   in the browser: worker starts, lines match the PDF (forced breaks, hyphens,
   justified spacing), page breaks follow the engine, export downloads the PDF,
   thumbnail renders. **Measure keystroke → updated page latency** (promised
   to the user: typing must never wait on layout; target ≈ the spike's 35–45 ms
   to catch up). Check edge cases: offsets with inline elements (links, inline
   math, footnotes), lists, headings with chapter breaks, cover page (engine
   page 1 = cover), title block.
5. Delete what is now dead: `renderPrintHtml` and the print HTML renderer in
   `packages/document-export/src/print/` (keep `print-css.ts`, `print-front.ts`,
   `toc.ts`, bibliography CSS that `sheet-css.ts` and the page view use), its
   tests, `scripts/performance/benchmark-documents.ts` usage; Paged.js mentions
   in `print-css.ts` and `page-features/index.ts`.
6. Build the Tauri app (`bun run build:desktop`) and run
   `bun scripts/smoke-desktop-app.ts`. Not checked anywhere: macOS, Windows.
7. Docs: `AGENTS.md` and `CLAUDE.md` still describe Paged.js printing and the
   Electron app (CLI distribution section); `docs/tauri-typst-plan.md` needs
   milestones 4–5 marked; `apps/tauri/README.md` should say it is the app.
8. Commit in stages with the attribution line; CI has not run on any of this.
