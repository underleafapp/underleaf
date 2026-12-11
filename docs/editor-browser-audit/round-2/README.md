# Editor audit — second round

This round adds **40 distinct regressions, B53–B92**, after the first 52 repairs. It uses disposable local V2 drafts, the Codex in-app browser, native clicks/typing/file pickers/keyboard actions, downloaded HTML, and the export dialog's actual Typst source. The original user document is preserved.

Failures were reproduced against the first-round repairs before changing the relevant behavior. B84's multiword font-ID case was confirmed in the HTML codec regression rather than a before screenshot. The file-caption issue is an invalid nested interactive structure; a caption click did **not** produce a confirmed download, and this report makes no such claim. Browser debugger/cleanup timeouts are excluded from the count.

The media round-trip rows represent different node contracts and their separate lost fields. They share one property-preservation repair. Properties are encoded without source children, so a partial selection imports only selected text. Imports remain bounded, schema-validated, and assign fresh clipboard IDs.

## Reproductions, repairs, and tests

All rows below have an implemented repair and a regression assertion. Final check totals and browser verification are recorded below the table.

| ID | Reproduction and original failure | Repair / regression coverage |
|---|---|---|
| B53 | Select text and inspect size input: exposed as an unnamed button instead of a textbox. | Use a popover anchor and named decimal textbox; `editor-round-two-formatting.test.tsx`. |
| B54 | Enter `12.5`: persisted as `12px`. | Retain decimal pixels; formatting test plus real browser selection. |
| B55 | Enter `-5`: applied positive `5px`. | Validate the whole input, reject negative/junk/nonfinite values; formatting tests. |
| B56 | Set `1`, click decrease: persisted `0px`, hiding text. | Clamp steps to 1–100; lower and upper boundary tests. |
| B57 | Select an unformatted H6: control says 16 while rendered size is 14px. | Map H4–H6 defaults and honor block-level sizes; parameterized formatting tests. |
| B58 | Open alignment: four radio menu choices have no names. | Name left/center/right/justify; formatting test. |
| B59 | Open alignment on normal text: every choice is unchecked. | Normalize default/start to left and end to right; default-radio test. |
| B60 | Open text color: swatches expose unnamed menu items. | Accessible color names; formatting test. |
| B61 | Inspect color menu: tooltip buttons wrap interactive menu items, adding competing focus targets. | Tooltip uses the menu item itself; nested-interaction assertion. |
| B62 | Choose October 6 from calendar: badge changes but calendar remains open. | Close after committing the date; real calendar interaction test and browser verification. |
| B63 | Toggle disclosure has neither a title nor expansion state. | Announce Expand/Collapse plus title and `aria-expanded`; Enter-key test. |
| B64 | Edit a link: unlink icon has no accessible name. | Name Remove link; real floating-toolbar test. |
| B65 | Submit `javascript:alert(1)`: silently retains old URL with no explanation. | Invalid state and announced validation message; real toolbar test verifies unchanged URL. |
| B66 | Insert unsupported HTTPS embed: empty frame with caption only. | Actionable safe URL fallback or unavailable status; media control test. |
| B67 | Video resize handle announces minimum 92 but Home stops at 100. | Share actual media bounds between pointer/keyboard/ARIA; video and tweet-bound tests. |
| B68 | Insert image placeholder: clickable div cannot be reached as a native keyboard control. | Native Add an image button, disabled when read-only/loading; control test. |
| B69 | Select two images in one picker, then undo: only second disappears. | One marked history batch, including replacement; reverse upload-completion undo/redo test and one-start-per-file test. |
| B70 | Load corrupt image fixture: only browser broken-image icon appears. | Visible error status retaining image identity and edit controls; error-event test. |
| B71 | Chart has `showValues: true`: editor displays no numeric labels. | Pass and render setting on editable/static surfaces; chart preview test. |
| B72 | Chart has `barRadius: 14`: editor always uses 2px. | Honor bounded configured radius and legacy alias; chart preview test. |
| B73 | Chart values ±1.7e308: real exported source contains NaN/-Infinity ticks and 0.05cm bars. | Scale before subtracting; source geometry test plus real PDF compilation/text inspection. |
| B74 | Code line contains nested `code_syntax` "const": editor shows it, export source omits it. | Traverse descendant text; source and real PDF text tests. |
| B75 | Search language `js`: JSON appears, JavaScript is absent; stored alias label remains "js". | Normalize common aliases for display/search/check state; parameterized language tests. |
| B76 | Paste exported date HTML: populated and raw dates all become Pick a date. | Preserve canonical date/rawDate properties; date round-trip test. |
| B77 | Paste exported video: URL, width, alignment and caption disappear. | Restore validated video properties; parameterized media test. |
| B78 | Paste exported audio: source and caption disappear. | Restore audio properties; media round-trip test. |
| B79 | Paste exported file: name, source and caption disappear. | Restore file properties; media round-trip test. |
| B80 | Paste exported embed: URL/settings lost, fallback text becomes unrelated paragraphs. | Restore embed as one typed node; media round-trip test. |
| B81 | Paste exported chart: title/categories/series/settings disappear. | Preserve complete chart properties; chart round-trip test. |
| B82 | Paste exported code: language becomes Auto, "js" header becomes source text. | Import actual code lines separately from presentation controls; code round-trip test. |
| B83 | Open HTML export: repeated spaces, tabs and soft breaks collapse on display. | Pre-wrap prose, retain selected whitespace on import; HTML display/import tests. Original downloaded bytes contained the whitespace. |
| B84 | Export `fontFamily: source-serif-4`: CSS emits ID instead of bundled family "Source Serif 4". | Resolve catalog IDs and quote CSS family names containing digits; DOM style, round-trip, and computed browser font checks. |
| B85 | Export right-aligned 220px image: figure starts x=280 in x=240..1040 block instead of at the right edge. | Inline-block figure and zero margins; alignment test and browser geometry. |
| B86 | Export 2000px image: document scroll width grows to 2280 at 1280 viewport. | Clamp figure itself to parent width; HTML containment test. |
| B87 | Export 4×400px table: table width 1701, wrapper overflow visible, whole page widens. | Scroll within a bounded table wrapper; HTML layout test. |
| B88 | Dashed and spacer dividers both show the same 2px solid line in editor and HTML. | Shared variant styles on both surfaces; HTML style assertions. |
| B89 | Explicit lineHeight 1.5 exports without its style: browser computes 25.6px / 16px = 1.6. | Preserve explicit default-valued line height on paragraphs/headings; HTML test. |
| B90 | File caption textarea is inside download anchor, creating nested interactive content and polluting link name. | Separate caption focus target outside link; real media DOM test. |
| B91 | File download anchor is assigned button role without button keyboard behavior. | Retain native link semantics and download attribute; real media DOM test. |
| B92 | Export 240px video: native video is 300px wide and spills beyond its figure. | Size native video/audio/embed to their container; HTML CSS test and browser geometry. |

## Evidence

- [Fixture source](evidence/fixtures.json) contains the main and image/table stress documents.
- [Original downloaded HTML](evidence/before.html) and [actual original Typst source](evidence/before.typ) preserve the failures.
- [Layout export before layout fixes](evidence/before-layout.html) includes the earlier property-import fixes, but retains the reproduced image/table/divider layout failures.
- [Before layout screenshot](evidence/before-layout.png).
- [Repaired HTML downloaded through the export dialog](evidence/repaired.html).
- [Repaired layout screenshot](evidence/repaired-layout.png) and [computed layout measurements](evidence/layout-after.json). At a 581px viewport, the document scroll width is 581px, the 2000px figure is clamped to 533px, the right-aligned 220px figure ends at its parent's right edge, and the 1701px table scrolls inside its 533px wrapper. The earlier 1280px check also showed no page overflow. The video and its figure both measure 240px; explicit 1.5 line height computes to 24px at 16px text size; Source Serif 4 is the computed font.
- [Two-image picker / undo / redo and resize checks](evidence/upload-check.json), with [resize screenshot](evidence/upload-resize.png). One undo removes both completed uploads; one redo restores both. Home sets the selected image to its announced 92px minimum.
- [Reloaded paste screenshot](evidence/paste-reloaded.png), [saved V2 pasted document](evidence/pasted-document.json), and [round-trip checks](evidence/round-trip-check.json). Final verification uses the HTML clipboard plus a keyboard paste, waits for the asynchronous handler, checks the server save, and reloads. Dates, video/audio/file/embed captions, chart datasets and settings, and JavaScript code survive; all IDs are unique and none reuse source IDs. Pasting into the middle of an existing paragraph preserves its surrounding text.
- [Machine-readable check results](evidence/checks.json).
- [Live PDF preview](evidence/pdf-preview.png) shows both charts, valid extreme-value axes/bars, and `const sample = 42;` in a rendered one-page document.

## Validation

The final verification order was **typecheck → full tests → production build**. All passed, with **4,058 tests in 447 files**. The focused PDF pipeline also passed **283 tests in 8 files**, including real Typst compilation and PDF text assertions for extreme chart values and nested code tokens.

Test inventory validation passed across all six tiers. Architecture checks passed against the existing baseline (809 production modules, zero import cycles); bundle budgets passed (164.2 KiB shell, 691.9 KiB editor, 49.0 KiB global CSS). No architecture or bundle baseline was changed. The build reports its existing large-chunk/browser-externalization warnings. Whitespace checks passed.

Regression coverage is in `editor-round-two-formatting.test.tsx`, `editor-round-two-controls.test.tsx`, `media-placeholder-upload.test.tsx`, `replace-upload-placeholders.test.ts`, and the expanded HTML, chart, language, resize-handle, Typst serialization, and real compilation suites. The prior 52 repairs remain in place.

Browser PDF verification used a separate chart/code fixture without corrupt media and passed after an uninterrupted run. Earlier stress sessions showed worker timeouts and development-page reloads; those are excluded from the 40 findings. The combined corrupt-media stress document's complete PDF output remains unverified. Native OS file-drop testing retains the first audit's limitation; this round exercises a real multi-file picker, upload completion, resize controls, and undo/redo.
