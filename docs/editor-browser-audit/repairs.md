# Editor audit repairs

All 52 findings from the original [browser audit](README.md) have repairs and
regression coverage. The original audit remains a record of the failures before
these changes. Geometry and visibility checks use the real in-app browser; unit
and pipeline checks cover editing behavior, saved metadata, and exports.

| Cases | Repair | Regression coverage |
| --- | --- | --- |
| B01 | Preserve the mounted route while deferred providers load; publish clean hydration before navigation | [__root.test.tsx](../../src/routes/__root.test.tsx), [saving-integrity.test.tsx](../../src/editor/document/saving-integrity.test.tsx); direct `/new` creates and opens a document; command menu still opens with editor commands |
| B02 | Show one reachable workspace panel below 900 px, starting on Editor | [compact-document-workspace.test.tsx](../../src/components/compact-document-workspace.test.tsx); actual Editor, Agent and PDF tabs at 573 × 758 |
| B03 | Insert the normal upload/URL placeholder for slash Image | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx): insertion never calls `window.prompt` |
| B04, B05 | Name deletion and resize controls; allow arrow, Home and End resizing | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx), [resize-handle.test.tsx](../../src/components/ui/resize-handle.test.tsx); actual pointer drag and keyboard resize |
| B06 | Serialize an empty table paragraph as empty cell content | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts) |
| B07 | Distribute TSV over a rectangle, expand the table, unmerge overlaps in one undo step | [markdown-paste.test.ts](../../src/editor/markdown-paste.test.ts), [paste-table.test.ts](../../src/editor/paste-table.test.ts): values, stable IDs, undo/redo, existing attribute spans |
| B08 | Resolve block action paths by stable ID after reordering | [transforms-audit.test.ts](../../src/components/editor/transforms-audit.test.ts) |
| B09 | Preserve URL hashes and follow anchors after hydration | [use-block-anchor.test.tsx](../../src/editor/use-block-anchor.test.tsx); actual saved depth-six link remained in the URL and scrolled into view |
| B10 | Isolate Mermaid rendering in a temporary container and clean up on failure | [mermaid.test.ts](../../src/lib/mermaid.test.ts): no leaked DOM, error rendering suppressed |
| B11 | Display the actual diagnostic and reveal its affected block, opening Editor when needed | [pdf-live-preview.test.tsx](../../src/components/pdf-live-preview.test.tsx): diagnostic, editor activation, selection and scrolling |
| B12 | Bound portrait height in the editor and fit media within printable page height | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts): 100 × 1600 image produces one page; browser image height 530.59 px at 758 px viewport height |
| B13 | Import and render descriptive image alt text | [html.test.ts](../../src/editor/export/html.test.ts); actual browser images have the fixture descriptions |
| B14 | Load Drawesome styles and reserve a 420 px canvas for its tools | Browser: Size & opacity button is 32 × 32 px inside the canvas; clicking opens usable Size and Opacity sliders; existing drawing edit/undo tests pass |
| B15 | Give tagged equations the full available row width | Browser: formula right edge 333.79 px, tag left edge 496.35 px at 573 px viewport width; no overlap |
| B16 | Remove LaTeX display tags before math conversion and render equation numbering separately | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts): aligned tagged math with caption compiles |
| B17 | Reuse one Typst footnote label for repeated references | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts) |
| B18 | Handle footnote backlinks on click, including keyboard-generated clicks | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx): Enter focuses a single reference or opens the multiple-reference picker |
| B19 | Name task checkboxes from task text | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx): accessible name and checked state change |
| B20 | Preserve muted strike-through styling for completed PDF tasks | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts) |
| B21 | Import list starts and item values; honor explicit numbering restarts | [html.test.ts](../../src/editor/export/html.test.ts), [codec-cross-format.test.ts](../../src/editor/export/codec-cross-format.test.ts), [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts) |
| B22 | Accept CSS RGB/RGBA, transparent alpha, and standard named colours | [escape-typst.test.ts](../../src/lib/templates/escape-typst.test.ts), [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts) |
| B23 | Name every column preset and deletion action | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx): named controls and successful layout change |
| B24 | Insert inline paste as a fragment within the current paragraph | [markdown-paste.test.ts](../../src/editor/markdown-paste.test.ts): paste in the middle of text retains one paragraph |
| B25–B28 | Import table width, row height, cell borders and cell alignment | [html.test.ts](../../src/editor/export/html.test.ts), [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx), [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts) |
| B29, B30 | Name row drag buttons and exclude their control cells from the data grid | [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx): named row action and correct accessible cell count |
| B31 | Export camel-case, lowercase and existing Plate attribute spans; reserve occupied grid positions | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), [compile.test.ts](../../src/editor/export/typst/compile.test.ts), [editor-browser-controls.test.tsx](../../src/components/ui/editor-browser-controls.test.tsx), [paste-table.test.ts](../../src/editor/paste-table.test.ts); actual HTML retains colspan/rowspan 2 |
| B32, B33 | Export resized row heights and per-edge border overrides | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts) |
| B34 | Indent every TOC heading depth | Browser levels 2–6: 26, 50, 74, 98, 122 px; static depth-six coverage in [html.test.ts](../../src/editor/export/html.test.ts) |
| B35 | Configure non-native popover triggers for keyboard activation | [popover.test.tsx](../../src/components/ui/plate/popover.test.tsx): span/div triggers open with both Enter and Space |
| B36 | Insert inline Markdown inside the selected container | [markdown-paste.test.ts](../../src/editor/markdown-paste.test.ts): bold paste stays in the empty callout |
| B37 | Keep incomplete numeric input local until a finite value is complete | [chart-number-input.test.tsx](../../src/components/ui/chart-number-input.test.tsx): minus, negative zero, decimal, exponent, external update, nonfinite value, blur |
| B38 | Preserve image pixel width in imported metadata and HTML/PDF exports | [html.test.ts](../../src/editor/export/html.test.ts), [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts); actual resized image exports at its chosen width |
| B39 | Export one MathML representation per equation | [html.test.ts](../../src/editor/export/html.test.ts); actual exported document contains one math element |
| B40, B41 | Include standalone column layout and sized chart bar containers | [html.test.ts](../../src/editor/export/html.test.ts); actual exported columns share a row and bars have nonzero height |
| B42 | Export TOC anchors and corresponding heading destinations | [html.test.ts](../../src/editor/export/html.test.ts); clicking the actual exported link updates the hash and reaches depth six |
| B43 | Export semantic task rows with attached markers and completion styling | [html.test.ts](../../src/editor/export/html.test.ts), [block-list.test.tsx](../../src/components/ui/block-list.test.tsx); list/task round-trip contracts in [codec-cross-format.test.ts](../../src/editor/export/codec-cross-format.test.ts) and [html.test.ts](../../src/editor/export/html.test.ts) |
| B44 | Retain syntax token classes and supply standalone colour rules | [html.test.ts](../../src/editor/export/html.test.ts); actual keyword colour is rgb(199, 146, 234) |
| B45 | Include inline callout card and icon layout | [html.test.ts](../../src/editor/export/html.test.ts); actual exported callout background is rgb(244, 244, 245) |
| B46 | Fit drawings within standalone page width | [html.test.ts](../../src/editor/export/html.test.ts); actual SVG width 432 px in a 480 px viewport |
| B47 | Export an empty print page-break marker | [html.test.ts](../../src/editor/export/html.test.ts); actual computed break-before is page, with no printed marker label |
| B48 | Export footnote reference and return anchors | [html.test.ts](../../src/editor/export/html.test.ts); both actual forward and back links update the destination hash |
| B49 | Embed selected document and node font faces into downloaded HTML | [html-fonts.test.ts](../../src/editor/export/html-fonts.test.ts), [api-client.test.ts](../../src/lib/api-client.test.ts); download has two embedded Caveat faces, loaded and rendered in the browser |
| B50 | Fit numeric column sizes as proportional tracks within the printable width | [serialize.test.ts](../../src/editor/export/typst/serialize.test.ts), real [compile.test.ts](../../src/editor/export/typst/compile.test.ts): partially resized last column no longer emits 474 pt |
| B51 | Preserve caption line breaks with pre-wrap | [html.test.ts](../../src/editor/export/html.test.ts); actual two-line caption and computed white-space pre-wrap |
| B52 | Provide a Default / Latin Modern Roman font choice | [document-settings-sheet.test.tsx](../../src/components/document-settings-sheet.test.tsx): restores default after another font is selected |

## Browser evidence

The checks use synthetic local documents and image fixtures. Browser actions
include dragging the actual image handle, arrow-key resizing, opening drawing
tools, switching compact workspace tabs, loading a saved block link, opening
the deferred command menu, generating the PDF preview, and downloading HTML
through the normal export controls.

- [Image drag handles and two-line caption](evidence/repaired-images.jpg)
- [Recorded browser measurements](evidence/repair-browser-checks.json)
- [Repaired tagged math and chart](evidence/repaired-math-chart.jpg)
- [Drawing controls](evidence/repaired-drawing.jpg)
- [Narrow standalone HTML](evidence/repaired-html.jpg)
- [Exported TOC and code](evidence/repaired-toc-code.jpg)
- [Downloaded regression HTML](evidence/repaired-export.html)

The downloaded HTML embeds fonts. Its synthetic image URLs still refer to the
local fixture server, as in the original audit; portable image asset packaging
was outside the reported findings.

## Verification

The full suite passed **4,013 tests across 443 files**. The dedicated PDF
pipeline passed **280 tests across eight files**, using the real Typst compiler
for compilation cases. Type checking, the test-tier inventory, architecture
guard, and whitespace checks passed. The architecture baseline was not changed.

Production build and bundle budgets passed (`bun run build`, `bun run check:bundle`).
Vite emitted its large-chunk advisory; no build errors occurred. Bundle and
architecture baselines were not changed.
