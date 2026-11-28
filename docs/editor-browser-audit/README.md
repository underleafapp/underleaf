# Editor browser stress audit — 2 October 2026

Completed browser audit: **52 reproducible findings** (13 P1, 39 P2). These are observable failure cases, not a claim of 52 unrelated root causes or 52 required patches. The older `docs/editor-audit.md` automated regression tally is excluded.

Follow-up work: [repairs for the first 52 findings](repairs.md) and [40 additional findings and repairs, B53–B92](round-2/README.md).

## Environment

- Checkout: local working tree, application code unchanged.
- Vite: `http://localhost:5174`; local Pages API: `http://localhost:8789`.
- Actual local D1/R2 persistence, current migrations, synthetic `Browser Audit` account.
- Desktop viewport: 1440 × 900; initial narrow viewport: 573 × 758.
- Files: synthetic PNG/SVG fixtures, no personal files.
- Setup problems (another project occupying 8788, Bun's Node shim hanging Pages, and unapplied local migrations) are excluded from product findings.

Test documents persisted locally:

- Images, Mermaid, chart, drawing, and tagged math: [image stress document](http://localhost:5174/new?draft=d9802574-f7c9-4622-b647-3b48732ae9fd).
- Rich text, tables, columns, callout, footnotes, TOC, and exports: [formatting stress document](http://localhost:5174/new?draft=A5ijfktxSH2E).

The local development servers and synthetic session must be available to use those links. Fixtures and source evidence below also support reproducing the cases in another test account.

P1 means a blocked workflow, substantial content/layout damage, or an unusable export. P2 covers narrower interaction, accessibility, or formatting defects. These priorities are audit estimates.

## Highest-impact groups

- **Paste:** ordinary text splits paragraphs (B24); formatted text escapes callouts (B36); spreadsheet ranges collapse into one cell (B07).
- **Images and drawing:** unbounded tall images (B12), inaccessible resize controls (B05), unusable drawing toolbar (B14).
- **PDF:** empty cells emit error text (B06), merged spans disappear (B31), resized column widths distort the table (B50), valid tagged equations fail compilation (B16).
- **HTML:** duplicate math (B39), absent chart bars (B41), lost columns (B40), broken task/callout layouts (B43/B45), and dead navigation (B42/B48).
- **Workspace:** creation can hang (B01), narrow layout hides the writing surface (B02), Mermaid errors leak into the page (B10).

## Confirmed findings

| ID | Priority | Finding | Reproduction and observed result |
|---|---|---|---|
| B01 | P1 | Direct `/new` can remain on Loading document after successful creation | Open `/new` while authenticated. Local API saves a V2 draft successfully, but the route remains `/new` and the editor stays on Loading document. Both Vite and built app reproduced this. Opening the newly persisted ID with `?draft=…` succeeds. Creation navigation/provider lifecycle is an investigation target, not an established cause. |
| B02 | P1 | Narrow default workspace hides the editor | At 573 × 758 with default AI/Editor/Preview panels, the screenshot contains only AI Agent; Editor is present in the accessibility tree but offscreen. The editor's primary writing surface is inaccessible without changing panel state. |
| B03 | P2 | Slash Image fails inside the in-app browser | Type `/`, search Image, select Image. The menu closes, removes the slash, and inserts nothing. Console: `prompt() is not supported` from `insertMedia` via `transforms.ts`. This is an in-app-browser compatibility failure; normal browsers may support the prompt. |
| B04 | P2 | Image toolbar Delete has no accessible name | Paste a PNG, click it. The media toolbar exposes Edit link, Caption, and an unnamed button displaying a trash icon. A keyboard/screen-reader user cannot identify the deletion action. |
| B05 | P2 | Image resize handles have no keyboard or accessible control | Hover/select an image; mouse drag handles resize successfully. Neither handle appears as an actionable/focusable control in the accessibility tree. No role, name, value, or keyboard alternative is offered. |
| B06 | P1 | Empty table cells export as error text | Insert a 2×2 table using `/Table`. Empty cells produce `#text[…Unsupported inline p]` in Typst and visible error text in the PDF. Filling one cell fixes only that cell. See `evidence/table.typ`. |
| B07 | P2 | Spreadsheet text paste collapses a range into one table cell | Paste `A\tB\tC\nD\tE\tF\nG\tH\tI` into the first table cell. All three rows become paragraphs inside that cell, with the other cells empty; no range distribution or table expansion occurs. |
| B08 | P2 | Block-menu Move Up can be disabled for a lower block | Drag an image to the beginning, then open the lower table's block handle. Copy link identifies the table correctly, but Move Up stays disabled. Move Down works on the table. The enabled/disabled calculation is stale relative to the selected menu target. |
| B09 | P2 | Copied block links lose their anchor on load | Copy the lower table's block link and open it in a second in-app tab. Hydration removes `#block-…` from the URL, and the target remains below the viewport. Screenshot `evidence/block-link.jpg`; measured target top 898.5 px in a 720 px viewport. |
| B10 | P1 | Mermaid parse errors leak graphics outside the application and survive recovery | Insert Mermaid, open Code, enter `graph TD\n A[unclosed`, then repair to `graph LR\n A[restored] --> B[okay]`. Two error SVGs remain after the valid diagram returns. Their rectangles start at y=900 and 1008.7 below the 900 px application. They add global scrolling and appear beneath the workspace. |
| B11 | P2 | PDF compile failures omit the actionable cause and target | Break an image URL or Mermaid source. Preview shows only “Typst compilation failed / Check the document content and try again.” The actual Mermaid line/parser details exist in console logs but are omitted from the preview. The failing block is not identified. |
| B12 | P1 | Tall images are unbounded in both editor and PDF | Paste synthetic 100×1600 PNG. It stretches to 752×12032 px in the editor. PDF compilation produces a second page with a full-width portrait extending beyond page height instead of scaling the complete image into the page. `evidence/tall-image-and-leak.jpg`. |
| B13 | P2 | Pasted image alt text is absent from the rendered image | Paste HTML image with `alt="QA orange and blue landscape"`. The rendered image's DOM `alt` is null and it has no accessible image description. |
| B14 | P1 | Drawing tools are unstyled and clipped out of the canvas | Insert Drawing Canvas. Undo/Redo/pens render after the fixed-height canvas and are clipped by its overflow boundary; Size & opacity has a 0×0 rectangle. `drawesome/styles.css` is never imported. Painting works, but the visible controls cannot change tools or colours. `evidence/drawing-toolbar.jpg`. |
| B15 | P2 | Equation tags overlap the equation text | Paste `$$\\begin{aligned} a &= b+c \\\\ d &= e \\end{aligned} \\tag{QA}$$`. KaTeX shows `(QA)` on top of the aligned equation, rather than to its right. Reproduced in a clean document. `evidence/tagged-math.jpg`. |
| B16 | P1 | Valid tagged LaTeX breaks PDF compilation | The same aligned equation with `\\tag{QA}` renders in the editor but produces a PDF compile failure. Remove only `\\tag{QA}` and the preview recovers. This is separate from B15's editor layout defect. |
| B17 | P2 | Reusing a footnote creates duplicate numbered notes in the PDF | Paste `First note[^1]. Second use[^1].` with one `[^1]: …` definition. Editor shows `[1]` twice; Typst emits two independent `#footnote[…]` calls, so the PDF shows references 1 and 2 and repeats the same definition. `evidence/footnotes-tasks.jpg`, `evidence/rich-text.typ`. |
| B18 | P2 | Footnote navigation cannot be activated with the keyboard | Focus “Back to reference 1” in a document with two references and press Enter. `aria-expanded` stays false and no reference picker opens. The handler runs only on mouse-down; the click handler prevents the keyboard-generated click. |
| B19 | P2 | Task checkboxes have no accessible item label | Paste completed and pending tasks. Each checkbox has an empty accessible name although its adjacent task text is visible. A screen reader cannot distinguish the task being toggled. |
| B20 | P2 | Completed task styling is lost in PDF export | A checked task is struck through and muted in the editor. Typst exports only `☑ Completed` without a strike or equivalent state styling; the PDF shows ordinary text. `evidence/rich-text.typ`. |
| B21 | P2 | HTML ordered-list starts and per-item numbering are discarded | Paste `<ol start="5"><li>Starts at five</li><li value="9">Jump to nine</li></ol>`. Editor and PDF renumber these as 1 and 2. |
| B22 | P2 | Valid CSS RGB/RGBA colours disappear in PDF export | Paste text with `color:rgba(255,0,0,0.5)` and `background-color:rgba(0,255,0,0.5)`. DOM retains and displays both styles, but Typst emits plain `Half red Half green`. A table header imported as `rgb(0,255,0)` also loses its green fill. The colour normalizer accepts hex only. `evidence/rich-text.typ`, `evidence/merged-table.typ`. |
| B23 | P2 | Column layout toolbar controls have no accessible names | Insert 3 Columns Layout and focus a column. All five layout presets and the delete button are unnamed buttons. The user cannot identify the layout or deletion action through accessibility tools. |
| B24 | P1 | Ordinary single-line text paste splits the current paragraph | Put the caret after `clipboard` in `Plain clipboard test`, copy plain text `INSERT`, and paste with Cmd+V. Result is three paragraphs: `Plain clipboard`, `INSERT`, ` test`. Pasting into an empty paragraph also leaves that empty paragraph before the new one. This is the actual clipboard path, not a text-typing helper. |
| B25 | P2 | Pasted table width is discarded | Paste a 600 px wide HTML table with three columns. The editor substitutes three 120 px columns (368 px including its controls) instead of preserving the supplied width. |
| B26 | P2 | Pasted table row height is discarded | Paste a table row with `height:100px`. It renders at 50 px. The editor supports row sizing but does not import it. |
| B27 | P2 | Pasted cell borders are discarded | Paste a green header cell with `border:3px solid red`. Background imports, but the border becomes the editor's ordinary grey grid line. |
| B28 | P2 | Alignment directly on a pasted table cell is discarded | Paste `<td style="text-align:right">D</td>`. Both the cell and its inner paragraph render at start alignment, with D at the left. Paragraph-level alignment elsewhere imports correctly. |
| B29 | P2 | Table row drag controls are unnamed | Every table row exposes an unnamed button for its drag handle. Unlike the named table-toolbar actions, these controls give no action or target description to a screen reader. |
| B30 | P2 | Table editing controls add a fake data column to accessibility | Each row includes a normal accessible empty `td` for the row handle, before the user's data cells. It is not hidden or marked presentation, so the accessible table has an extra blank column. |
| B31 | P1 | Merged cells lose their spans during PDF export | Paste a table with a header spanning two columns and a body cell spanning two rows. Editor renders both spans; actual source export emits neither `colspan` nor `rowspan` and shifts later cells into wrong columns. `evidence/merged-table.typ`. |
| B32 | P2 | Table row resize is ignored by PDF export | Drag the bottom edge of the D/E row from 50 px to 195 px. Editor stretches correctly; exported Typst has no row sizes and PDF keeps the compact row. `evidence/table-resize.jpg`, `evidence/merged-table.typ`. |
| B33 | P2 | Cell border edits are ignored by PDF export | Select D → Cell borders → No Border. Editor removes all four borders from D, but source export still applies the same full grid stroke to every body cell. `evidence/merged-table.typ`. |
| B34 | P2 | TOC hierarchy flattens heading levels 4–6 | Paste headings at levels 4, 5, and 6, then insert Table of Contents. All three entries have the same left padding as level 1, while level 2 is indented. Only depth 1–3 variants exist. `evidence/toc-depth.jpg`. |
| B35 | P2 | Date and equation popovers do not open from keyboard activation | Focus the Today badge or rendered equation and press Enter. `aria-expanded` remains false; pointer activation opens them. Non-native span/div triggers are configured as native buttons. The date trigger also has no button role. |
| B36 | P1 | Inline Markdown paste escapes a callout | Insert an empty Callout and paste `Callout **bold** and _italic_.` at its caret with Cmd+V. An ordinary paragraph appears below the empty callout. Typing in the same callout stays inside. Related to B24's block insertion, but this additionally breaks container membership. `evidence/callout-paste.jpg`. |
| B37 | P2 | Chart cells prevent ordinary typing of negative numbers | Select Performance/Q1, type `-`, then `5`. The minus sign immediately normalizes to zero and the final value is positive 5. Pasting -5 in one operation works. Intermediate numeric input is committed too early. |
| B38 | P2 | Pasted image width is discarded | Paste the landscape as `<img src="…" alt="QA orange and blue landscape" width="150">`. It renders at the editor's 752 px content width and the saved image node contains no width. This discards a separately supported sizing field, in addition to B13's alt text loss. |
| B39 | P1 | HTML equations render twice | Export the valid aligned equation to HTML and open the generated document in the in-app browser. Both the MathML and unstyled KaTeX HTML are visible. `evidence/html-math.jpg`. Removing every class also removes KaTeX's accessibility/visibility rules. |
| B40 | P2 | HTML column layouts stack vertically | Export the two-column block. Column ONE, TWO, and THREE all appear at the same x coordinate, at successive y positions. The column containers lose their flex layout because classes are stripped. |
| B41 | P1 | HTML bar charts lose every bar | Export the Quarterly results chart with values 5, 1.5, 42, and 60. The standalone page shows only Q1–Q4 and the legend. The Q4 bar has height 0; its percentage height has no sized parent after layout classes are removed. `evidence/html-chart.jpg`. |
| B42 | P2 | HTML table of contents contains dead buttons | Export the TOC and click Table import stress. It remains an ordinary button with no destination, and the matching heading stays below the viewport. The export has neither navigation handlers nor anchor links. `evidence/html-math.jpg`. |
| B43 | P2 | HTML task lists become numbered lists with detached controls | Export Completed (checked) and Pending (unchecked). They appear as numbered list items, with the checked button above Completed and a tiny empty button above Pending, instead of checkbox rows. Completed also loses its strike styling. The check icon itself survives. `evidence/html-tasks-footnotes.jpg`. |
| B44 | P2 | HTML code loses syntax colours | Export the highlighted Python block. Keywords and literals become monochrome in the standalone page. Indentation is preserved. The syntax classes are stripped without replacement styles. `evidence/html-code-drawing.jpg`. |
| B45 | P2 | HTML callouts lose their card and icon layout | Export the Warning callout. Its icon becomes a separate line and its background, border, inset, and side-by-side layout disappear. The inline background variable has no styling rule consuming it. `evidence/html-chart.jpg`. |
| B46 | P2 | HTML drawings overflow a narrow page | Export the painted drawing and view at 480 × 800. The SVG remains 800 px wide; document scroll width reaches 824 px and the drawing runs offscreen. `evidence/html-drawing-narrow.jpg`. |
| B47 | P2 | HTML page breaks become printed label text | Insert Page Break and export HTML. The output contains literal “Page Break” with automatic break-before/break-after, and no print-break rule. The marker is printed as document content rather than starting a new page. `evidence/html-code-drawing.jpg`. |
| B48 | P2 | HTML footnotes lose reference navigation | Export the repeated footnote. References become plain `<sup>[1]</sup>` text; the definition and references have no linking anchors. Clicking the reference cannot jump to its note. `evidence/html-body.html`. |
| B49 | P2 | HTML exports omit the selected bundled font | Select Caveat and export HTML. The wrapper specifies `font-family: Caveat` but supplies no font files or @font-face; the browser has zero document font faces and displays ordinary serif text instead of handwriting. `evidence/html-font.jpg`, `evidence/html-export.html`. |
| B50 | P1 | Table column resizing distorts PDF widths | Drag the last column's right handle from x=441 to x=795. The table is 722 px wide and fits the 752 px editor. Typst emits `(1fr, 1fr, 474pt)` instead of converting the stored pixel size; 474 pt alone exceeds the roughly 454 pt printable A4 width. The PDF squeezes the first columns into narrow wrapped text and pushes the table into the margin. `evidence/wide-table.typ`, `evidence/wide-table-export.jpg`. |
| B51 | P2 | HTML image captions collapse explicit line breaks | Resize the landscape to 600 px; its caption is `Caption with **bold** & $x$` followed by a new line `Second line`. Editor shows two lines. Export HTML and open it: the caption becomes one line. The newline survives as text, but `white-space: normal` collapses it and no `<br>` is emitted. `evidence/caption-editor.jpg`, `evidence/caption-html.jpg`. |
| B52 | P2 | The default document font cannot be selected again | Open Font Family on a new/default document. The trigger says Latin Modern Roman, but all 11 available choices are unchecked and none is Latin Modern Roman or Default. After choosing Caveat, the same picker offers no way to restore the original font. `evidence/default-font-picker.jpg`. |

## Related causes and implementation targets

These groups should be triaged together rather than opened as independent fixes automatically:

| Findings | Implementation target / evidence |
|---|---|
| B24, B36 | `src/editor/markdown-paste.ts`: inline paste takes the block `insertNodes` path. |
| B06 | `src/editor/export/typst/serialize-text.ts` and table child serialization: empty paragraphs reach the unsupported-inline fallback. |
| B17 | Footnote serialization emits a new Typst footnote for every occurrence of the same identifier. |
| B22 | `src/lib/templates/escape-typst.ts`: colour normalization excludes CSS rgb/rgba. |
| B31, B32, B33, B50 | `src/editor/export/typst/render-tables.ts`: canonical span keys, row/border metadata, and pixel-to-point sizing need review. |
| B14 | `src/components/ui/drawing-node.tsx`: missing Drawesome stylesheet and fixed overflow boundary. |
| B18, B35 | Footnote/date/equation components: mouse-down-only handlers or non-native triggers configured as native buttons. |
| B37 | `src/components/ui/chart-node.tsx`: intermediate numeric input is normalized before the user finishes typing. |
| B39–B46 | `src/editor/export/html.ts`: removes all class attributes; the standalone wrapper does not replace the required component styles. |
| B47, B48, B51 | Static node renderers also lack print breaks, reference anchors, or explicit caption line breaks. |
| B49, B52 | HTML font packaging and the catalog's omission of the bundled default are separate concerns. |

## Verified working paths

- PNG clipboard upload through the actual local upload API, editor rendering, and PDF preview.
- Real image block drag/drop and right-handle resize from 752 → 268 → 92 → 600 px, with preserved 2:1 aspect ratio.
- Multiline image caption containing literal Markdown/math punctuation.
- Changing an image to a broken URL produces a broken-image icon and a PDF compilation error; Undo restores the original URL and preview.
- Chart negative value `-5` is accepted and rendered below the baseline; nonfinite `1e309` normalizes to zero.
- Chart decimal entry 1.5 works.
- Table duplicate creates fresh, unique node IDs; changing three columns to two preserves the third column's content.
- HTML export preserves code indentation, bold/italic/underline/strike/superscript/subscript/highlight, quote styling, table spans, and resized row height.

## Evidence

- Screenshots in [evidence](./evidence/) capture editor, PDF, and standalone HTML failures.
- `.typ` files were copied from the actual Typst source output in the export dialog.
- `html-body.html` was copied from the actual HTML output in that dialog. `html-export.html` applies the application's unchanged `wrapHtmlDocument` wrapper, with the selected Caveat font; `image-export.html` uses its unchanged `createExportJob` adapter. Both were then rendered and tested in the in-app browser. This avoids relying on a download event that the test browser did not expose reliably.
- [fixtures](./evidence/fixtures/) contains the synthetic images used for testing.
- `document.json` is an intermediate persisted V2 snapshot of the image stress document, not the final state of every test.

## Scope and limitations

No application code was changed or fixed. The audit exercises UI and real local persistence; source inspection supports diagnosis after a visible failure.

External operating-system file drops could not be completed with the available cross-window drag controls, so that path remains **unverified**. Binary PNG clipboard uploads, in-editor block drag/drop, real image-handle resizing, and HTML image paste were exercised. SVG, corrupt PNG, and tiny/panoramic fixtures are supplied for follow-up file-drop testing; their presence is not a claim that those uploads were successfully tested.

AI generation, collaboration, quota enforcement, and production authentication were outside this editor interaction audit. A suspected PDF font-preview mismatch and standalone-image portability were not established reliably and are excluded from the count.

Unconfirmed observations are not included in the confirmed count. Browser automation input failures are also excluded.
