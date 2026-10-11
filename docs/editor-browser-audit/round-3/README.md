# Editor audit — third round

This round records **50 additional failure cases, B93–B142**, using the Codex in-app browser and disposable local V2 documents. **These findings are not repaired in this round.** Earlier uncommitted repairs are preserved.

The cases are counted by broken user/document contract, not by an assertion that each needs a separate patch. Related variants are grouped within rows: block/leaf numeric sizes, block/inline equations, table resize dimensions, import formatting, and list prefix/nesting failures. Editor, HTML, Word, PDF, and clipboard boundaries can fail independently; those boundaries are explicit below and in [findings.json](findings.json).

## How to reproduce

Run the existing frontend/API with the local audit configuration in `tmp/browser-audit/`. The two valid source documents are [main fixture](evidence/fixture.json) and [nested fixture](evidence/extras.json). They were loaded through the real local drafts API, not injected into React state. Browser URLs used were:

- Main: `http://localhost:5174/new?draft=2f6e023e-0717-4671-b373-9730b7b32ddf`
- Nested: `http://localhost:5174/new?draft=7cac3adb-90e2-497b-b8dc-68f7456935b2`
- Word main import: `http://localhost:5174/new?draft=UIEtTwRY2umm`
- Word nested import: `http://localhost:5174/new?draft=AZUkB8BWL4-X`
- Isolated clipboard destination: `http://localhost:5174/new?draft=53ffb999-d8f9-4ccd-994d-8cb7a3b9b209`

Native UI interactions include keyboard menus, caption editing, image URL editing, real HTML clipboard paste, file chooser import, and review commit. The HTML bodies and Typst source were captured from the actual export UI. Word files were generated with the app’s actual `plateToDocxBlob` codec, then uploaded using Home’s real Word picker/review flow. Browser download integration did not provide a captured DOCX download, so these files are **codec outputs, not claimed browser downloads**.

For diagnostic Word generation, math plugin registration is stubbed only to avoid Node’s CSS-module import limitation, with the correct inline/element/void flags. Actual static math components and KaTeX rendering are used. An earlier incorrect registration that dropped math before conversion was corrected and excluded. Microsoft Word visual rendering was not performed: Word encoding findings use ZIP/XML plus the app’s browser import.

PDF link and chart cases use the real Typst WASM compiler. All three focused PDFs compile with empty diagnostics.

## Findings

P1 indicates content loss or a blocked save/import action. P2 indicates wrong rendering, navigation, or inaccessible controls.

### B93 · P2 · Editor uses a catalog font ID as a CSS family

**Reproduce:** Open main fixture, paragraph r3-3 (`fontFamily: source-serif-4`).

**Expected:** Render the bundled Source Serif 4 family.

**Observed:** Computed editor family is literal source-serif-4, which has no matching @font-face. HTML and PDF resolve the same ID correctly.

Evidence: [editor-controls.json](evidence/editor-controls.json).

### B94 · P2 · Numeric font sizes change units in PDF

**Reproduce:** Compare r3-3/r3-5 with their actual exported Typst.

**Expected:** Keep the editor’s 18 CSS px size (13.5 pt).

**Observed:** Editor uses 18px; PDF emits 18pt, enlarging the same text by one third. Block and leaf cases are grouped here.

Evidence: [main.typ](evidence/main.typ), [editor-controls.json](evidence/editor-controls.json).

### B95 · P2 · Relative font sizes disappear in PDF

**Reproduce:** Load the 2rem leaf in r3-6 and inspect exported source.

**Expected:** Preserve its 32px visual size, or normalize it explicitly.

**Observed:** Editor applies 2rem; PDF emits the text without a size override. This is a separate unit-acceptance edge from decimal toolbar entry B54.

Evidence: [fixture.json](evidence/fixture.json), [main.typ](evidence/main.typ), [editor-controls.json](evidence/editor-controls.json).

### B96 · P2 · Empty bullet gains invented prose in PDF

**Reproduce:** Export the empty disc item r3-12.

**Expected:** Keep the empty marker without adding document text.

**Observed:** PDF inserts “Empty list item” into the published document.

Evidence: [fixture.json](evidence/fixture.json), [main.typ](evidence/main.typ).

### B97 · P2 · A numbered list starting at zero starts at one in PDF

**Reproduce:** Export r3-8 with listStart 0.

**Expected:** Start the PDF enumeration at zero, as HTML does.

**Observed:** Typst #enum omits start: 0 and uses its default one. This is PDF’s zero edge, not the repaired HTML start/value case B21.

Evidence: [main.typ](evidence/main.typ), [main-body.html](evidence/main-body.html).

### B98 · P2 · Table caption cannot be viewed or edited on the canvas

**Reproduce:** Open table r3-46 with its persisted two-line caption.

**Expected:** Show a caption control for the supported table caption.

**Observed:** No caption/control/text is present in the editor; HTML and PDF contain the caption.

Evidence: [table-editor.png](evidence/table-editor.png), [editor-controls.json](evidence/editor-controls.json), [main.typ](evidence/main.typ).

### B99 · P2 · Equation caption cannot be viewed or edited on the canvas

**Reproduce:** Open equation r3-52 with Equation caption.

**Expected:** Show the supported descriptive caption.

**Observed:** Only the math trigger appears; HTML and PDF include the stored caption.

Evidence: [editor-controls.json](evidence/editor-controls.json), [main-body.html](evidence/main-body.html), [main.typ](evidence/main.typ).

### B100 · P2 · Custom table-of-contents title is omitted

**Reproduce:** Open r3-53 / x3-20 and compare HTML with PDF source.

**Expected:** Display Custom outline title / Nested table of contents consistently.

**Observed:** Editor and HTML have entries only; PDF #outline honors the stored title.

Evidence: [extras-editor-ax.txt](evidence/extras-editor-ax.txt), [html-main-layout.json](evidence/html-main-layout.json), [main.typ](evidence/main.typ), [extras-browser.typ](evidence/extras-browser.typ).

### B101 · P2 · Column drag controls are unnamed

**Reproduce:** Tab to either grip in r3-24 or x3-19.

**Expected:** Announce the grip’s action and column.

**Observed:** Native accessibility exposes an empty button; it has tabindex 0 and no label. The named layout presets repaired in B23 are different controls.

Evidence: [editor-controls.json](evidence/editor-controls.json), [extras-editor-ax.txt](evidence/extras-editor-ax.txt).

### B102 · P2 · Populated equation edit triggers are unnamed

**Reproduce:** Tab to block and inline equations in extras.

**Expected:** Announce an edit-equation action with useful formula context.

**Observed:** Native accessibility reports unnamed pop-up buttons. DOM has no aria-label/labelledby. Block and inline variants are one finding.

Evidence: [extras-editor-ax.txt](evidence/extras-editor-ax.txt), [extras-editor-controls.json](evidence/extras-editor-controls.json).

### B103 · P2 · Callout icon menu does not support arrow navigation

**Reproduce:** Open Change callout icon; press ArrowRight on Tip / Idea (ArrowDown was also checked).

**Expected:** Move among icon choices using menu keyboard navigation.

**Observed:** Focus stays on Tip / Idea. The role=menu contains plain buttons and zero menuitems. Escape does close it.

Evidence: [callout-keyboard.json](evidence/callout-keyboard.json).

### B104 · P2 · Table size handles are pointer-only

**Reproduce:** Tab through the table’s column and row size controls.

**Expected:** Provide focusable size controls and keyboard adjustment.

**Observed:** Resize targets are DIVs with no role, tabindex, label, or keyboard action. Media resize sliders do have those semantics; all table dimensions are grouped.

Evidence: [editor-controls.json](evidence/editor-controls.json).

### B105 · P2 · Table-size picker cannot select a size from the keyboard

**Reproduce:** Open Table insertion submenu by keyboard; use arrow keys.

**Expected:** Select dimensions and insert a table without a mouse.

**Observed:** Picker remains 0×0; its role=button DIV is not focusable and grid dimensions update only on mouse movement.

Evidence: [table-picker-keyboard.png](evidence/table-picker-keyboard.png).

### B106 · P2 · HTML image captions discard rich formatting

**Reproduce:** Export r3-48 before the caption edit; compare its bold/italic caption with PDF.

**Expected:** Keep bold and italic caption leaves in HTML.

**Observed:** HTML figcaption is plain text without strong/em elements. Metadata retains the source marks, but visible HTML loses them.

Evidence: [fixture.json](evidence/fixture.json), [main-body.html](evidence/main-body.html), [html-main-layout.json](evidence/html-main-layout.json), [main.typ](evidence/main.typ).

### B107 · P2 · Hydrated consecutive numbered items all show one

**Reproduce:** Load extras x3-2, x3-3, x3-4: consecutive decimal items without explicit restarts.

**Expected:** Display 1, 2, 3, as their PDF enumeration does.

**Observed:** Editor accessibility announces 1, 1, 1. HTML creates three separate OLs with no start, also restarting each at one. These two surfaces are grouped.

Evidence: [extras-editor-ax.txt](evidence/extras-editor-ax.txt), [list-numbering.png](evidence/list-numbering.png), [html-extras-layout.json](evidence/html-extras-layout.json), [extras-browser.typ](evidence/extras-browser.typ).

### B108 · P2 · HTML list indentation is applied twice

**Reproduce:** Inspect main’s indent-1 and indent-2 lists in exported HTML.

**Expected:** Apply each configured indent once.

**Observed:** Both the paragraph and child list get 24px (or 48px) left margins. Indent 1 shifts 48px; indent 2 shifts 96px.

Evidence: [html-main-layout.json](evidence/html-main-layout.json), [main-body.html](evidence/main-body.html).

### B109 · P2 · HTML table caption collapses soft line breaks

**Reproduce:** Export table caption r3-46 with an embedded newline.

**Expected:** Show two caption lines, as PDF does.

**Observed:** Caption source has a newline, but computed white-space is normal and innerText is one line. This is the table caption path, not image-caption newline B51.

Evidence: [html-main-layout.json](evidence/html-main-layout.json), [main.typ](evidence/main.typ).

### B110 · P1 · Word export drops URL-backed images

**Reproduce:** Generate main.docx from the editor fixture; import it through Home → Import → Word.

**Expected:** Keep PNG/SVG image content, or clearly report conversion failure.

**Observed:** DOCX has no image media/drawing entries; browser review reports 0 images. Only the first image’s caption remains. Local HTTP image URLs are valid and render/export to PDF.

Evidence: [main.docx](evidence/main.docx), [word-structure-proof.json](evidence/word-structure-proof.json), [word-import-review.png](evidence/word-import-review.png), [word-import-saved.json](evidence/word-import-saved.json).

### B111 · P1 · Word export drops chart bars

**Reproduce:** Export r3-47 / x3-41 to Word and inspect/import the result.

**Expected:** Retain a readable chart graphic with its data.

**Observed:** Word has loose labels, numbers and legend text, with no chart/drawing representing the bars. Import creates ordinary paragraphs.

Evidence: [word-document.xml](evidence/word-document.xml), [extras-word.xml](evidence/extras-word.xml), [word-import-saved.json](evidence/word-import-saved.json).

### B112 · P2 · Word export stacks columns vertically

**Reproduce:** Export r3-24 / x3-19.

**Expected:** Keep the configured side-by-side column layout.

**Observed:** DOCX emits ordinary sequential paragraphs; no column section or equivalent layout is generated. Import shows Column one then Column two.

Evidence: [word-document.xml](evidence/word-document.xml), [word-import-saved.json](evidence/word-import-saved.json).

### B113 · P1 · Word export joins separate quoted paragraphs

**Reproduce:** Export the two paragraphs inside r3-18.

**Expected:** Keep a paragraph or line separator between them.

**Observed:** One Word paragraph contains Quote first paragraphQuote second paragraph with no separator; the browser import preserves that joined text.

Evidence: [word-document.xml](evidence/word-document.xml), [word-structure-proof.json](evidence/word-structure-proof.json), [word-import-saved.json](evidence/word-import-saved.json).

### B114 · P1 · Word export does not encode soft line breaks

**Reproduce:** Export multiline r3-7.

**Expected:** Encode the two line breaks as Word breaks.

**Observed:** Newlines sit inside a w:t text run with no w:br. The real import reads Explicit 1.0 line height Second line Third line as one line.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [word-import-saved.json](evidence/word-import-saved.json).

### B115 · P2 · Word writes unresolved catalog font IDs

**Reproduce:** Export source-serif-4 text and document font.

**Expected:** Use Word family name Source Serif 4.

**Observed:** w:rFonts uses ascii/hAnsi source-serif-4; Word cannot map that ID to the bundled font. This is Word’s font boundary, separate from editor CSS and repaired HTML B84.

Evidence: [extras-word.xml](evidence/extras-word.xml), [word-structure-proof.json](evidence/word-structure-proof.json), [extras-styles.xml](evidence/extras-styles.xml).

### B116 · P2 · Word reuses decimal numbering for a Roman list

**Reproduce:** Export r3-11 after the decimal/nested-alpha list.

**Expected:** Use upper-Roman numbering for Roman item.

**Observed:** Roman item refers to decimal numId 1 instead of a Roman numbering definition; the PDF uses I. correctly.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [main-numbering.xml](evidence/main-numbering.xml), [main.typ](evidence/main.typ).

### B117 · P2 · Word omits table captions

**Reproduce:** Export r3-46 to Word.

**Expected:** Keep Table caption line one / line two.

**Observed:** Neither caption text occurs in word/document.xml or the imported document, although HTML and PDF contain it.

Evidence: [word-document.xml](evidence/word-document.xml), [word-import-saved.json](evidence/word-import-saved.json), [main.typ](evidence/main.typ).

### B118 · P2 · Word heading links point to nonexistent bookmarks

**Reproduce:** Export the TOC/internal heading links.

**Expected:** Make link targets match exported heading bookmarks.

**Observed:** Links use block-r3-1 / block-x3-21; bookmark names are r3-1 / x3-21. The targets do not exist in the DOCX.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json).

### B119 · P1 · Word drops task-list text

**Reproduce:** Export x3-24, the completed task.

**Expected:** Keep both its completion state and Completed round three task.

**Observed:** Word contains only ☑; the task’s text is absent. Browser import confirms a list containing the checkbox glyph alone.

Evidence: [extras-word.xml](evidence/extras-word.xml), [word-extras-review-dom.txt](evidence/word-extras-review-dom.txt), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B120 · P1 · Word drops a persisted freehand drawing

**Reproduce:** Export x3-30, a valid persisted red stroke.

**Expected:** Keep the drawing as a graphic or clearly warn about loss.

**Observed:** HTML/PDF serialization has its SVG; Word has no drawing/media and keeps Drawing caption only. This differs from remote-image fetch policy.

Evidence: [extras-body.html](evidence/extras-body.html), [extras-browser.typ](evidence/extras-browser.typ), [extras-word.xml](evidence/extras-word.xml), [word-structure-proof.json](evidence/word-structure-proof.json).

### B121 · P1 · Word drops inline and block equations

**Reproduce:** Export x3-31 / x3-33 and import extras.docx in the browser.

**Expected:** Keep the expressions as math, an image, or readable TeX.

**Observed:** Inline content becomes Math [zero-width character] after; the block equation leaves only Ratio equation. No expression or OMML survives. Both math variants are grouped.

Evidence: [extras-word.xml](evidence/extras-word.xml), [word-extras-review-dom.txt](evidence/word-extras-review-dom.txt), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B122 · P2 · Word footnotes have no working reference/return connection

**Reproduce:** Export reference/definition new-note.

**Expected:** Keep a numbered reference connected to its rich definition.

**Observed:** There is no native footnote part/reference; the return hyperlink targets footnote-ref-x3-25, which has no bookmark. Definition and reference are loose body text.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [extras-word.xml](evidence/extras-word.xml).

### B123 · P2 · Word inline code loses its monospace font

**Reproduce:** Export the inline code leaf in x3-37.

**Expected:** Render code in a monospace family.

**Observed:** The Word run has lightGray highlight only, without a font/style override. Block code does receive Courier New, so this is the inline-code renderer.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [extras-word.xml](evidence/extras-word.xml).

### B124 · P2 · Word encodes double line height as triple spacing

**Reproduce:** Export x3-36, fontSize 24px and lineHeight 2.

**Expected:** Use auto line spacing 480 (2×240).

**Observed:** Word writes w:spacing line=720, lineRule=auto, meaning 3× spacing. This finding is based on the document encoding, not a claimed Microsoft Word screenshot.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json).

### B125 · P1 · Word import inserts literal Markdown instead of rich inline content

**Reproduce:** Home → Import → Word → select main.docx or extras.docx → commit.

**Expected:** Restore bold/italic/strike and interactive links as native leaves/nodes.

**Observed:** Saved V2 leaves contain **STRONG**, *emphasis*, ~~struck~~ and [text](url) literally, without the corresponding marks/links. Those symptoms share one import parsing boundary.

Evidence: [word-extras-import-saved.json](evidence/word-extras-import-saved.json), [word-extras-imported.png](evidence/word-extras-imported.png), [word-import-saved.json](evidence/word-import-saved.json).

### B126 · P1 · Word import corrupts list prefixes and nesting

**Reproduce:** Import main.docx / extras.docx through Home.

**Expected:** Keep clean item text, hierarchy and numbering.

**Observed:** Native numbered items contain literal - prefixes; the nested lower-alpha item is flattened into List continued’s text. Prefix and hierarchy symptoms are grouped.

Evidence: [word-import-saved.json](evidence/word-import-saved.json), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B127 · P2 · Word import discards paragraph presentation properties

**Reproduce:** Import x3-36 Word style probe from extras.docx.

**Expected:** Retain supported right alignment, font family, size and line height.

**Observed:** Word XML has jc=right, rFonts and sz; saved V2 is a plain p with a text leaf and no styling. Related paragraph properties are grouped.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B128 · P1 · Word import flattens subscript and superscript notation

**Reproduce:** Import the sub/super runs in main.docx / extras.docx.

**Expected:** Keep subscript/superscript marks on the appropriate leaves.

**Observed:** DOCX has valid w:vertAlign runs; saved V2 contains plain text sub super, changing mathematical/scientific notation.

Evidence: [word-structure-proof.json](evidence/word-structure-proof.json), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B129 · P1 · Word import loses code blocks and indentation

**Reproduce:** Import the two-line TypeScript block from extras.docx.

**Expected:** Keep one code_block with two code_line children and two leading spaces on line 2.

**Observed:** The review and saved V2 contain two normal paragraphs. The second is const second = 2; without indentation; language and code identity are gone.

Evidence: [extras-word.xml](evidence/extras-word.xml), [word-extras-review-dom.txt](evidence/word-extras-review-dom.txt), [word-extras-import-saved.json](evidence/word-extras-import-saved.json).

### B130 · P1 · Word review content covers its action buttons

**Reproduce:** Open Word import review at the measured 1280×720 viewport.

**Expected:** Keep Cancel and Import as new draft clickable.

**Observed:** Detail scroll area lies over the footer. Hit-testing the import button’s center returns the scroll viewport; clicking does not commit. Keyboard Enter commits successfully.

Evidence: [word-import-review.png](evidence/word-import-review.png), [word-review-controls.json](evidence/word-review-controls.json).

### B131 · P2 · Word review’s include-item checkbox is unnamed

**Reproduce:** Open any selected item in Word review and inspect/tab to its inclusion checkbox.

**Expected:** Announce include/exclude plus item context.

**Observed:** Checkbox has no text, aria-label, aria-labelledby or linked label; native accessibility exposes an unnamed checkbox.

Evidence: [word-review-controls.json](evidence/word-review-controls.json), [word-extras-review-dom.txt](evidence/word-extras-review-dom.txt).

### B132 · P2 · PDF splits formatted inline container text into paragraphs

**Reproduce:** Export x3-5/x3-6/x3-9 with direct inline leaves, marks, links and math.

**Expected:** Keep Alpha bold omega and the other inline sequences on one paragraph.

**Observed:** Actual Typst inserts blank paragraph separators between each leaf/inline node; formatting creates spurious separate paragraphs. Callout and quote variants are grouped.

Evidence: [extras-browser.typ](evidence/extras-browser.typ), [extras.json](evidence/extras.json).

### B133 · P2 · PDF internal links are URL actions instead of document destinations

**Reproduce:** Compile x3-21 heading and x3-23 internal link with real Typst.

**Expected:** Navigate to the heading inside the PDF.

**Observed:** PDF annotation has unsafeUrl #block-x3-21 and no dest. Generated headings lack matching Typst labels.

Evidence: [internal-link.typ](evidence/internal-link.typ), [internal-link.pdf](evidence/internal-link.pdf), [internal-link-geometry.json](evidence/internal-link-geometry.json).

### B134 · P2 · PDF chart grid extends into the A5 margin

**Reproduce:** Compile x3-41 on A5 with normal 2.5cm margins.

**Expected:** Fit the plot inside 9.8cm printable width.

**Observed:** Plot origin 2.5cm + fixed 9cm grid needs 11.5cm. Grid ends around 396.85pt while printable right edge is 348.66pt; it intrudes into the right margin. This is not a claim of page clipping.

Evidence: [a5-chart.typ](evidence/a5-chart.typ), [a5-chart.pdf](evidence/a5-chart.pdf), [a5-chart.png](evidence/a5-chart.png), [a5-chart-geometry.json](evidence/a5-chart-geometry.json).

### B135 · P2 · Mermaid source editor is unnamed

**Reproduce:** Open Edit Code on x3-29, then tab to its textarea.

**Expected:** Announce Edit Mermaid source or equivalent.

**Observed:** Native accessibility reports an unnamed text entry area; it has only a sample-code placeholder and no associated label.

Evidence: [extras-editor-controls.json](evidence/extras-editor-controls.json), [extras-editor-ax.txt](evidence/extras-editor-ax.txt).

### B136 · P2 · Editor shows footnote identifiers instead of promised numbers

**Reproduce:** Load valid new-note reference and definition, then compare PDF.

**Expected:** Use matching numbered references/definitions for the advertised numbered-footnote feature.

**Observed:** Editor displays [new-note] and new-note; PDF uses the first numbered footnote. Identifier and displayed ordinal are conflated in the editor.

Evidence: [extras-editor-controls.json](evidence/extras-editor-controls.json), [extras-editor-ax.txt](evidence/extras-editor-ax.txt), [extras-browser.typ](evidence/extras-browser.typ).

### B137 · P2 · HTML paste freshens heading IDs but not internal link targets

**Reproduce:** Paste the isolated heading/link HTML fragment with a lead-in paragraph using HTML clipboard + ⌘V, save, and inspect V2.

**Expected:** Remap the link to the pasted heading’s new ID.

**Observed:** Heading becomes 1486d058-09c6-4a28-ba29-ee4e588eb04e; link remains #block-x3-21. No x3-21 target exists. This minimal fragment saves successfully, independently of B142.

Evidence: [clipboard-link-proof.json](evidence/clipboard-link-proof.json), [clipboard-link-saved.json](evidence/clipboard-link-saved.json), [clipboard-link.png](evidence/clipboard-link.png).

### B138 · P1 · Editing an image caption removes existing rich marks from saved data

**Reproduce:** Open r3-48’s bold/italic caption and append edited.

**Expected:** Keep formatting on the original caption leaves.

**Observed:** CaptionTextarea replaces the array with one plain text leaf. Server-saved V2 confirms bold and italic were removed. Unlike B106, this changes the canonical content.

Evidence: [fixture.json](evidence/fixture.json), [caption-edited-saved.json](evidence/caption-edited-saved.json).

### B139 · P2 · Invalid media URL submission fails silently

**Reproduce:** Select SVG fixture → Edit link → enter javascript:alert(1) → Enter.

**Expected:** Reject unsafe URL and show an accessible explanation.

**Observed:** Old image URL remains; field stays open with no error, aria-invalid or description. Ordinary link validation B65 is repaired; this separate media URL editor is not.

Evidence: [media-url-invalid.png](evidence/media-url-invalid.png), [media-url-controls.json](evidence/media-url-controls.json).

### B140 · P2 · Escape cannot dismiss the media URL editor

**Reproduce:** With the URL field open and focused, press Escape.

**Expected:** Close the popover and return focus appropriately.

**Observed:** Dialog count remains one and focus remains on the URL field; repeated Escape also leaves it open.

Evidence: [media-url-controls.json](evidence/media-url-controls.json).

### B141 · P2 · Media URL editor lacks a dialog and input name

**Reproduce:** Select an image → Edit link, then inspect native accessibility.

**Expected:** Name the edit-image-URL dialog and its field.

**Observed:** Dialog has neither label nor labelledby, and URL input has no label association. The embed-only placeholder is not an action-specific image URL name. Dialog/field naming are grouped.

Evidence: [media-url-controls.json](evidence/media-url-controls.json).

### B142 · P1 · A valid complex exported HTML paste becomes unsaveable

**Reproduce:** Paste extras-body.html through the real HTML clipboard into the disposable destination; attempt Save/Home.

**Expected:** Insert a valid V2 fragment, or fall back safely without corrupting live content.

**Observed:** Editor shows default/empty equations, chart and footnote reference; preview says Invalid input: expected string, received undefined. Save/Home reports that live content could not be saved; server still has the original one-node draft. One undo recovers it.

Evidence: [clipboard-paste-dom.txt](evidence/clipboard-paste-dom.txt), [clipboard-invalid.png](evidence/clipboard-invalid.png), [clipboard-paste-saved.json](evidence/clipboard-paste-saved.json), [extras-body.html](evidence/extras-body.html).

## Checks and exclusions

The four diagnostic probes in `tmp/browser-audit/round-3/probe.test.ts` completed in one Vitest worker. They record real codec/PDF output and exceptions; **their completion is not a claim that the defects are fixed or that 50 regression tests pass**. The clipboard codec probe records a `display` exception under jsdom; it is supporting diagnostic context, not counted as another product issue or asserted as the browser failure’s proven cause.

No production source was changed during this round, so typecheck/full tests/build were not rerun as repair validation. The earlier 4,058-test result belongs to the prior repair round.

Excluded from the count: lazy drawing controls before loading; duplicate accessibility entries for an aria-hidden native task input; browser download/viewport limitations; development reload/worker artifacts; unsupported chart showLegend and array-caption settings; an unverified nested-toggle collapse case; missing font-face CSS in the diagnostic HTML wrapper; Mermaid’s documented PDF-specific rendering behavior; publishing options not exposed as supported Word settings; and the HSL-color extension of an earlier color finding. No native OS file drop result is claimed in this round.

The invalid complex paste was undone to recover the disposable destination. The isolated internal-link paste was then saved successfully; its persisted V2 evidence makes B137 independent of B142. The original user document was not changed.
