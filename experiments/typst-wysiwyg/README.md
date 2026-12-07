# Spike: Typst layout with an exact page view in the editor

**Question.** If Typst lays documents out instead of Chromium and Paged.js, can
the editor (Plate, `contentEditable`, the browser DOM) still show the same pages,
lines and breaks as the PDF, and fast enough while typing?

**Answer: yes.** With Typst 0.15.1 used as a Rust library:
- Forcing Typst's line breaks in the DOM reproduces them in 532 of 532 blocks.
- Browser and Typst line widths agree to within 0.47pt.
- Justified right edges land within 0.007pt of the margin.
- A keystroke takes 7–11ms of layout plus about 4ms to read every line's
  position from the frames natively, for a 28-page document on a slow server core.
- In the browser, with the same reader built to WASM and running in a Web
  Worker (`demo/`), a keystroke reaches an updated page in 35–43ms (median).
  Every block still matches Typst after typing, splitting and joining
  paragraphs, and switching between ragged and justified text.

One condition: the browser must use the same optical size as Typst (Finding 2).

## Setup

- **Corpus** (`corpus.ts`): 532 blocks (paragraphs, two heading levels, list
  items), 11,939 words of real prose from `PRD.md`, `FEATURES.md` and four docs.
  That's 28 A4 pages in Typst 0.15.
- **One spec for both sides** (`layout-spec.ts`): A4, 25mm margins, Source
  Serif 4 from `public/fonts/catalog/` at 11pt, list text indented 1.5em.
- **Typst, two ways:**
  - `frames/`, a Rust binary using `typst` 0.15.1 as a library. It implements
    `World` and walks the laid-out frames (`FrameItem::Text`) to get each line's
    start offset, width, page and baseline. This is what the editor's worker
    would run.
  - `typst-layout.ts`, the first pass: `@myriaddreamin/typst-ts-node-compiler`
    0.7.0 (bundles Typst 0.14.2), reading lines back from the PDF with pdf.js.
- **Browser** (`dom-measure.ts`): headless Chromium 1248 through Playwright,
  with the same font files and the same text width.
- **Machine:** 2 vCPU Neoverse-N1 (an AWS ARM server core, slower per core than an M1).

## Findings

1. **Forced breaks reproduce Typst's lines exactly: 532 of 532 blocks, in both
   ragged and justified text.** The mechanism is plain CSS that Plate can render
   as decorations:
   - the paragraph gets `white-space: nowrap`;
   - the leaf that starts each line gets `::before { content: "\A"; white-space: pre }`;
   - `::after { content: "-" }` goes where Typst hyphenated.

   The text stays one editable run.

2. **Widths agree to within 0.47pt** (Typst 0.15, ragged: mean -0.24pt, p99
   0.34pt, max 0.47pt over 1,233 lines). No line runs past the margin. Two
   settings make this work:
   - **Optical size.** Source Serif 4 and Inter in the catalog are variable
     fonts with an `opsz` axis.
     - Typst 0.15 sets `opsz` to the font size in **points** (11 at 11pt).
     - Chromium's `font-optical-sizing: auto`, which the app uses, sets it in
       **CSS pixels** (14.67 at 11pt).
     - Left alone, Chromium's lines came out about 6% narrower than Typst
       0.15's, or 2–3% wider than Typst 0.14's default instance. In the 0.14
       run, 448 lines ran past the margin, by up to 27pt (`bun run.ts --opsz`).
     - Fix: give every text style `font-variation-settings: "opsz" <size in pt>`.
       Typst 0.14 doesn't vary fonts at all, which is another reason to use 0.15.
       IBM Plex Sans has a width axis; Typst sets `wdth` from the font's stretch,
       and that needs the same check.
   - **Hinting on Linux.** Headless Chromium on Linux rounds each glyph's
     advance to a whole pixel unless started with `--font-render-hinting=none`.
     That moved widths by 2–3%. macOS uses fractional advances already. The
     Linux desktop build needs checking.

3. **Left to its own wrapping, the browser already breaks 511 of 532 blocks the
   same way in ragged text.** The other 21 have a line within a fraction of a
   point of the limit. Justified text agrees much less (344 of 532), because
   Typst uses Knuth–Plass line breaking and hyphenation there. With forced
   breaks this doesn't matter. It does mean that, while the editor waits for
   Typst, the interim frame is usually already right in ragged text.

4. **Justified text: per-line `word-spacing` puts every right edge within
   0.007pt of the margin.** That's the maximum, over all 1,207 lines. The
   spacing is computed from the DOM's own measured width of each line, so it's
   exact. Typst shrinks spaces too, so a line can be wider than the box before
   spacing (213 lines, up to 12.5pt); a negative `word-spacing` handles it.
   Typst 0.15 marks hyphenation with a soft hyphen (U+00AD); 0.14 used "-".

5. **Relayout after a keystroke**: typing 39 characters at character 120 of a
   paragraph, applied as incremental `Source::edit` calls, 28 pages, native.

   | Typing on | Ragged layout (median / p95) | Justified layout (median / p95) | Reading lines from frames |
   |---|---|---|---|
   | Page 1 | 7.7 / 8.3ms | 8.3 / 9.9ms | 4.2ms |
   | Middle | 7.4 / 9.8ms | 11.3 / 12.2ms | 4.1–5.4ms |
   | Last page | 7.2 / 7.7ms | 9.0 / 9.8ms | 4.2ms |

   - Cold layout of the whole document: 149ms ragged, 539ms justified.
   - The reading step re-aligns every block's characters. It could cover only
     the pages that changed and map text with glyph spans instead, which should
     bring it under 1ms.
   - Getting block positions with `here().position()` markers instead
     (typst.ts) cost 31ms per keystroke. The markers make Typst run another
     layout pass to resolve positions. Reading the frames avoids that.
   - WASM: the typst.ts WASM build (Typst 0.14) took 18.7ms median, 35.6ms p95
     per keystroke, layout only, in JavaScriptCore. Expect the frame reader in
     WASM to be about 2× native, so 15–25ms per keystroke on this core, less on
     a laptop.

6. **Size.** The typst.ts WASM build is 28MB (10.8MB gzipped). A build of just
   the frame reader (layout plus reading lines, no PDF, SVG or HTML) should be
   smaller, but it's still several MB. Load it after the editor's first paint.

7. **The demo (`demo/`): an editable page view of the 28-page corpus,
   laid out only by Typst.**
   - **How it works.** `frames/` is built to WASM and runs in a Web Worker. The
     text is plain `contentEditable`. After each edit, the model goes to the
     worker; Typst lays the document out and returns every block's page,
     baseline and line starts. The page then forces those breaks and puts each
     block on its baseline. Until the result arrives, the edited block wraps on
     its own. Requests that arrive during a layout are merged, so only the
     newest is laid out.
   - **Timings** (Chromium 1248 / V8, typing 39 characters 120ms apart, `demo/bench.ts`):

     | | Typst layout (median / p95) | Reading lines | Keystroke → page updated (median / p95) |
     |---|---|---|---|
     | Ragged, page 1 | 20.1 / 28.6ms | 7.9ms | 37 / 63ms |
     | Ragged, middle | 18.3 / 23.9ms | 7.9ms | 35 / 44ms |
     | Justified, page 1 | 19.2 / 27.2ms | 7.6ms | 43 / 57ms |

     Typed characters appear at once, because the browser inserts them itself.
     What follows 35–45ms later is only Typst's line arrangement, about two
     frames at 60Hz. WASM runs at about 2.7× native for layout and 2× native
     for reading.
   - **Start-up.** The WASM module starts in about 240ms, and the page shows
     its first Typst layout 1.3s after load. The module is 33.5MB (10.6MB
     gzipped) and includes PDF export. It hasn't been trimmed: no `wasm-opt`,
     and Typst's embedded assets are all still in.
   - **Checks.** After loading, after typing in ragged and justified text, and
     after Enter and Backspace, the browser's line starts equal Typst's in
     every block (532 of 532, and 533 of 533 after Enter). The worker writes
     Typst's PDF in 260–360ms.
   - **Overlay with the PDF** (`demo/compare-pdf.ts`, page 1 at 192 PPI). The
     same lines and hyphenation land on the same baselines. The browser's text
     sits about 1px (under 0.4pt) down and left of the PDF's, which is within
     rasterizer differences. Inside a justified line, words can be up to about
     1pt from the PDF, because Typst spreads the extra space a little
     differently than evenly per gap. Line ends agree. Typst right-aligns the
     list bullet inside its 1em box, and the CSS now does the same.

## What this means for the design

- Plate and `contentEditable` stay. The caret, selection, IME, spellcheck and
  clipboard are the browser's.
- A Rust crate wraps Typst: Plate value → Typst content → layout → lines. It
  compiles to WASM for the editor's Web Worker and to a native binary (or a
  `bun:ffi` library) for the CLI and MCP. After each edit, the worker returns:
  - for each block, its page and y;
  - for each line, its start offset, width, hyphen and word spacing.

  The editor applies these as decorations and styles, and `pagination.ts`
  places blocks from Typst's numbers instead of measuring the DOM.
- Until the worker answers, the paragraph being edited wraps normally.
- PDFs come from the same layout through `typst-pdf`, so there's no Chromium
  or Paged.js anywhere.

## Not covered yet

- **Making reading incremental.** Reading lines takes about 8ms in WASM
  because it re-aligns every block after each layout. Reading only the pages
  that changed, and mapping text with glyph spans, should take most of that
  away.
- **Trimming the WASM build** (`wasm-opt`, dropping unused Typst assets), and
  timing on a laptop.
- **Marks** (bold, italic, code, links, inline math) inside paragraphs. Each
  mark splits the text into separately shaped runs. Bold headings already
  matched, so the risk is low.
- **Other block types:** tables, block math, figures, footnotes, columns, the
  cover page and entry blocks. They need the converter and an `underleaf.typ`.
- **Hanging punctuation.** Typst's `overhang` was turned off to match the
  browser. Keeping it would need a negative margin on each line.
- **Chromium in Electron on macOS.**

## Running it

Typst through typst.ts (Typst 0.14), lines read from the PDF:

```bash
bun install
bun run.ts             # ragged right
bun run.ts --justify   # justified, hyphenated
bun run.ts --opsz      # browser's own optical sizing, to show the mismatch
bun latency.ts         # keystroke relayout with position markers
bun latency-nomarkers.ts
bun latency-wasm.ts    # typst.ts WASM build
```

The Rust frame reader (Typst 0.15.1); it needs Rust, gcc and libc6-dev:

```bash
(cd frames && cargo build --release)
bun run.ts --frames             # compare its lines with Chromium
bun run.ts --frames --justify
bun frames.ts                   # keystroke relayout plus frame reading
bun frames.ts --justify
```

The demo, with the reader built to WASM. It needs `rustup target add
wasm32-unknown-unknown` and `cargo install wasm-bindgen-cli --version 0.2.130`:

```bash
(cd frames && cargo build --release --target wasm32-unknown-unknown --lib \
  && wasm-bindgen --target web --out-dir ../demo/pkg target/wasm32-unknown-unknown/release/frames.wasm)
bun demo/serve.ts               # http://127.0.0.1:5178/
bun demo/bench.ts               # typing timings and line-break checks in Chromium
bun demo/compare-pdf.ts --justify   # overlay page 1 with Typst's PDF
```

Reports go to `out/<mode>/`, alongside the generated `doc.typ` or
`input.json` and the browser page `dom.html`.
