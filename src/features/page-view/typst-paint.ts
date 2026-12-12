
/**
 * When Typst draws the pages (`useTypstPages`), the editor's own content
 * stays on top of them as the editing layer: it keeps the selection, typing,
 * and every control, but draws nothing at all, not even the block being
 * edited, so what is on screen is always Typst's page. The caret and the
 * selection are drawn from Typst's lines (`TypstCaretLayer`). Controls
 * (`data-underleaf-ui`) are never hidden. The cover and the title block
 * (`data-typst-ghost`) are hidden the same way, also while being edited:
 * their fields keep the browser's caret, near where Typst set the text.
 */
const HIDDEN = [
  ".ul-sheet[data-typst-painted] [data-slate-editor] > *",
  ".ul-sheet[data-typst-painted] [data-typst-ghost]",
]
const inside = (selector: string) => `${selector} *:not([data-underleaf-ui], [data-underleaf-ui] *)`
// List markers, checkboxes and quote bars are often drawn by pseudo-elements.
const pseudo = (selector: string) => ["::before", "::after", "::marker"].flatMap((part) => [`${selector}${part}`, `${inside(selector)}${part}`])

const FOOTNOTE_NODE = ':is(.slate-footnoteDefinition, [data-slate-type="footnoteDefinition"])'
// The block wrapper marks a footnote definition itself (`block-draggable.tsx`): a `:has()` on every
// block made the browser restyle the whole document on each keystroke in a paragraph with inline nodes.
const FOOTNOTE = `:is(${FOOTNOTE_NODE}, [data-ul-footnote])`

export const TYPST_PAINT_CSS = `
${[...HIDDEN, ...HIDDEN.map(inside), ...HIDDEN.flatMap(pseudo)].join(",\n")} {
  color: transparent !important;
  -webkit-text-fill-color: transparent !important;
  text-decoration-color: transparent !important;
  text-shadow: none !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
  outline-color: transparent !important;
}
${HIDDEN.flatMap((selector) => ["img", "svg", "canvas", "video", "iframe"].map((tag) => `${selector} ${tag}:not([data-underleaf-ui] ${tag})`)).join(",\n")} {
  opacity: 0 !important;
}
/* Blocks are moved by their top margins (painted-placement.ts): flow roots keep a margin from
   collapsing into the block's own content. */
.ul-sheet[data-typst-painted] [data-slate-editor],
.ul-sheet[data-typst-painted] [data-slate-editor] > .ul-block {
  display: flow-root;
}
/* Editor-only notes (an empty reference list, a duplicate footnote) take room Typst does not give
   them, so over the drawn page they would sit on other text: they show while the block is hovered
   or selected. */
.ul-sheet[data-typst-painted] [data-slate-editor] > .ul-block:not(.relative) [data-ul-hint] {
  visibility: hidden;
}
/* A block out of view is skipped by layout, paint and hit tests, at the height it was last
   measured (painted-placement.ts writes both). One with something drawn over it (hovered,
   selected, dragged) is drawn whole, since containment would clip its gutter and handles. */
.ul-sheet[data-typst-painted] [data-slate-editor] > .ul-block[data-cv]:not(.relative) {
  content-visibility: auto;
}
/* A field of a record block or the title block keeps the browser's caret where Typst does not report its text. */
.ul-sheet[data-typst-painted] [data-edit-field] {
  caret-color: var(--ul-ink, currentColor) !important;
}
/* The title block's add and remove buttons sit where the browser lays the block out, over Typst's
   text; Enter in a name or an affiliation adds the next one, and Details… edits the rest. */
.ul-sheet[data-typst-painted] [data-typst-ghost] [data-entry-kind="title-block"] :is([data-edit-control], [data-edit-remove]) {
  display: none !important;
}
/* Controls inside hidden blocks get their own color back (they would inherit the transparent text). */
.ul-sheet[data-typst-painted] [data-slate-editor] [data-underleaf-ui],
.ul-sheet[data-typst-painted] [data-typst-ghost] [data-underleaf-ui] {
  color: var(--foreground);
  -webkit-text-fill-color: currentColor;
}
/* The caret and selection Typst's lines give (TypstCaretLayer) stand in for the browser's. */
.ul-sheet[data-typst-painted][data-typst-caret] [data-slate-editor],
.ul-sheet[data-typst-painted][data-typst-caret] [data-slate-editor] *:not([data-edit-field]),
.ul-sheet[data-typst-painted][data-typst-caret="field"] [data-edit-field] {
  caret-color: transparent !important;
}
.ul-sheet[data-typst-painted][data-typst-caret] [data-slate-editor] *:not([data-edit-field], [data-edit-field] *)::selection,
.ul-sheet[data-typst-painted][data-typst-caret="field"] [data-edit-field]::selection {
  background: transparent !important;
}
.ul-typst-caret {
  background: var(--ul-ink, currentColor);
  border-radius: 1px;
  animation: ul-typst-caret-blink 1.06s steps(1, end) 0.5s infinite;
}
@keyframes ul-typst-caret-blink {
  50% { opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .ul-typst-caret { animation: none; }
}
/* Typst prints a footnote's text at the foot of the page, not where the definition sits in the
   document: the definition leaves the flow; its caret is drawn where Typst printed it. */
.ul-sheet[data-typst-painted] [data-slate-editor] > ${FOOTNOTE} {
  position: absolute !important;
  left: 0;
  right: 0;
  z-index: 0;
  margin: 0 !important;
}
/* Debugging the editing layer: localStorage "underleaf-typst-debug" = "1" shows the editor's own text in red over Typst's page. */
html body .ul-sheet.ul-sheet.ul-sheet[data-typst-painted][data-typst-debug] [data-slate-editor] *:not([data-underleaf-ui], [data-underleaf-ui] *):not(#ul-never) {
  color: rgb(230 0 0 / 0.55) !important;
  -webkit-text-fill-color: rgb(230 0 0 / 0.55) !important;
}
`

/** Whether the editing layer's own text is shown in red over Typst's pages (localStorage "underleaf-typst-debug"). */
export function typstPaintDebug(): boolean {
  try {
    return globalThis.localStorage?.getItem("underleaf-typst-debug") === "1"
  } catch {
    return false
  }
}
