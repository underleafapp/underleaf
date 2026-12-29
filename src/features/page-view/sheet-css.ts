import type { PublishingSettings } from "@underleaf/document-core/schema"
import { parseFrontMatter } from "@underleaf/document-core/front-matter"
import { buildPrintCssParts, pageNumberLabel, printPageGeometry } from "@underleaf/document-export/print/print-css"
import { TOC_CSS } from "@underleaf/document-export/print/toc"
import { BIBLIOGRAPHY_CSS } from "@underleaf/document-export/print/page-features/bibliography-css"
import { coverWithFrontMatter, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml } from "@underleaf/document-export/print/print-front"
import { resolveFontFamily } from "@underleaf/document-export/fonts"
import { resolveTheme } from "@underleaf/document-core/theme"
import { documentFontFaces } from "@/editor/export/print/print-fonts"
import { PRINT_MODE } from "@/lib/print-mode"

/**
 * The editor's page view: the print stylesheet, scoped to the editor sheet.
 *
 * The rules are the ones the PDF is printed with (`buildPrintCssParts`), nested
 * under `.ul-sheet`, so type, spacing, tables and figures cannot drift from
 * the printed page. They are not in a cascade layer, so they win over the
 * Tailwind utilities the interactive nodes carry. A short list of editor-only
 * rules follows: resets for utilities that would change a block's metrics,
 * and the page-layout hooks the paginator (use-page-layout.ts) drives.
 */

const MM_TO_PX = 96 / 25.4
/** Desk showing between two sheets, in CSS pixels; none when printing, where each sheet is a page. */
export const PAGE_GAP_PX = PRINT_MODE ? 0 : 20

export interface SheetGeometry {
  widthPx: number
  heightPx: number
  marginPx: number
  /** Text area of a page. */
  contentHeightPx: number
  /** Bottom margin, desk gap and top margin: from one text area to the next. */
  jumpPx: number
  /** From the top of one sheet to the top of the next. */
  periodPx: number
}

export function sheetGeometry(publishing?: Partial<PublishingSettings>): SheetGeometry {
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  const widthPx = widthMm * MM_TO_PX
  const heightPx = heightMm * MM_TO_PX
  const marginPx = marginMm * MM_TO_PX
  return {
    widthPx,
    heightPx,
    marginPx,
    contentHeightPx: heightPx - 2 * marginPx,
    jumpPx: 2 * marginPx + PAGE_GAP_PX,
    periodPx: heightPx + PAGE_GAP_PX,
  }
}

/** Print rules that hide what cannot print. In the editor those blocks still have to be reachable. */
const PRINT_ONLY_RULES = [
  "details { display: none; }",
  "video, audio, iframe { display: none; }",
]

/** Every list item carries its list class (`ul-list-item`, from `listClass` in paragraph-node.tsx; never a `[class*=…]`, which the browser re-checks on any class change). */
const LIST_ITEM = `.ul-list-item`
/**
 * A top-level block (bare when read-only, inside its drag wrapper while editing) that is a list item.
 * The drag wrapper marks a list item itself (`data-ul-list`, `block-draggable.tsx`): a `:has()` that
 * any element can match, next to a sibling combinator, made the browser restyle every block after
 * the one being typed in, on each keystroke.
 */
const LIST_BLOCK = `:is(${LIST_ITEM}, [data-ul-list])`
/** A paragraph that is not a list item. */
const PARAGRAPH = `.slate-p:not(.ul-list-item)`
/** The block element right after a run of list items, at the top level or inside a callout, column or cell. */
const AFTER_LIST = `${LIST_BLOCK} + :not(${LIST_BLOCK}) > .slate-blockWrapper > [data-slate-node="element"], ${LIST_BLOCK} + [data-slate-node="element"]:not(${LIST_BLOCK})`

/** Rules the editor adds on top of the print rules. Kept free of anything that changes how content measures. */
const EDITOR_RULES = `
/* The sheets paint the paper; the gaps between them show the desk. */
& { background: transparent; }

/* App tokens the interactive nodes read, pointed at the document's own palette: paper stays paper in the app's dark mode. */
& {
  --foreground: var(--ul-ink);
  --background: var(--ul-bg);
  --muted-foreground: var(--ul-muted);
  --muted: var(--ul-fill);
  --border: var(--ul-rule);
  --font-heading: var(--ul-heading-font);
  color-scheme: light;
}
&[data-dark-paper] { color-scheme: dark; }

/* Structural rules sit below labels in contrast. Keep hand-styled tables and paper output intact. */
&.ul-continuous[data-dark-paper] {
  --ul-rule: color-mix(in srgb, var(--ul-ink) 19%, var(--ul-bg));
  --ul-rule-strong: color-mix(in srgb, var(--ul-ink) 36%, var(--ul-bg));

  table:not([data-styled]) { border-block-color: var(--ul-rule-strong); }
  table:not([data-styled]) tr:first-child > th { border-bottom-color: var(--ul-rule-strong); }
  blockquote { border-left-color: var(--ul-rule-strong); }
}

/* Pagination places blocks in one column. Print's two columns, applied to the padded editable,
   would fit all the text into a third of the page (the padding repeats in every column),
   so a two-column document is edited in one column at the full text width. */
.ul-body { columns: auto; }

/* Utilities on interactive nodes that would change print metrics. */
.slate-p { padding: 0; font-size: inherit; line-height: inherit; color: inherit; }
/* Links print at the weight of the text around them; keys print flat, with only their border. */
a { font-weight: inherit; }
kbd { background: none; box-shadow: none; }
h1, h2, h3, h4, h5, h6 { letter-spacing: normal; padding: 0; }
/* A section number always stands inline before the title, on the title's own line (never a line of its own, as WebKit can leave a non-editable inline). */
.ul-heading-number { display: inline-block; white-space: nowrap; vertical-align: baseline; }
/* Block wrappers must let margins collapse as they do on the printed page. */
.slate-blockWrapper { display: block; }

/* Lists: print wraps each item in its own list element; the editor marks the paragraph itself. */
.ul-list-item { margin-bottom: 0.2em; }
.ul-literal-check::marker { content: ""; }
.ul-literal-check { text-indent: -1.25em; }
${AFTER_LIST} { margin-top: calc(var(--ul-space) * 0.8); }
/* Rule: only the line and its margins. */
.slate-hr > [contenteditable="false"] { padding: 0; }
/* The text anchor Slate keeps inside a void block takes no room. */
:is(.slate-hr, .slate-img) > div:not([contenteditable]) { position: absolute; height: 0; overflow: hidden; }
/* Figures: the figure's own print margins, no editing padding. */
.slate-img { padding: 0; }
.slate-img figcaption textarea { margin-top: 0; display: block; }
li::marker, .ul-list-item::marker { color: var(--ul-muted); }
/* Controls drawn on the page (edit cards, pickers, toolbars) are app UI, not document text: they
   take the app's font and none of the page's type settings. Only what prints keeps the page font. */
[data-underleaf-ui] { font-family: var(--font-sans); font-size: 13px; line-height: 1.4; font-weight: 400; font-style: normal; letter-spacing: normal; word-spacing: normal; text-transform: none; text-align: left; text-indent: 0; hyphens: manual; font-variant: normal; font-feature-settings: normal; }
[data-underleaf-ui] :is(code, pre, kbd, textarea.font-mono, .font-mono) { font-family: var(--font-mono, ui-monospace, monospace); }
/* Text edited in place on the page (cover, resume, invoice): it is document text, so it keeps the
   page font; an empty field shows what goes there, and the field shows itself on hover and focus. */
[data-edit-field] { outline: none; border-radius: 2px; min-width: 1ch; transition: background-color 120ms; cursor: text; }
[data-edit-field]:hover { background: color-mix(in srgb, var(--ul-accent) 7%, transparent); }
[data-edit-field]:focus { background: color-mix(in srgb, var(--ul-accent) 10%, transparent); box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--ul-accent) 45%, transparent); }
[data-edit-field]:empty::before { content: attr(data-placeholder); opacity: 0.38; pointer-events: none; }
[data-edit-field]:empty { display: inline-block; }
/* Add and remove controls of an in-place block show while the pointer is over it. */
[data-edit-control], [data-edit-remove] { opacity: 0; transition: opacity 120ms; }
[data-entry-kind]:hover [data-edit-control], [data-edit-control]:focus-visible, :hover > [data-edit-remove], [data-edit-remove]:focus-visible { opacity: 1; }
/* The title block takes print's room until it is being edited: its empty parts and add buttons,
   which print leaves out, appear only while a field in it has focus. */
[data-entry-kind="title-block"]:not(:focus-within) :is([data-empty-part], [data-edit-control]) { display: none; }
[data-entry-kind="title-block"]:focus-within [data-edit-control] { opacity: 1; }
/* Record blocks (resume, invoice, key figures, memo, signatures) take print's room too: their empty
   optional parts and add rows appear only while a field in the block has focus. */
[data-entry-kind]:not(:focus-within) :is([data-empty-part], [data-edit-row]) { display: none; }
/* The cover leaves out empty fields as print does, and shows them to be typed into while it is pointed at or edited. */
.ul-cover:not(:hover):not(:focus-within) [data-empty-part] { display: none; }
/* Print gives the title block column-span: all, so its bottom margin never merges with the first
   heading's top margin; the two add up. Its own formatting context does the same here. */
[data-entry-kind="title-block"] { display: flow-root; }
/* Callouts: print padding and gap; the transparent edge keeps the text as wide as beside print's accent bar. */
.slate-callout { margin: 0.9em 0; padding: 0.75em 1em; border-left: 3px solid transparent; border-radius: 0 var(--ul-radius) var(--ul-radius) 0; }
.slate-callout > div { gap: 0.6em; }
.slate-callout > div > button { height: calc(var(--ul-leading) * 1em); }
.slate-callout .slate-p:last-child { margin-bottom: 0; }
/* Theorems: the label runs into the first line, as in print. */
.slate-theorem { margin: 0.9em 0; position: relative; }
.slate-theorem > [data-theorem-header] { float: left; margin: 0 0.35em 0 0; height: calc(var(--ul-leading) * 1em); }
/* The title field and kind picker are a small toolbar just above the block's top right, off the text. */
.slate-theorem > [data-theorem-header] > [data-theorem-controls] { position: absolute; bottom: 100%; right: 0; }
/* A proof ends with print's square on the last line. */
.slate-theorem > [data-theorem-qed] { margin-top: calc(var(--ul-leading) * -1em - var(--ul-space)); }
/* Side by side: the print layout, with a faint outline per column while the pointer is over the row. */
.slate-column_group { margin: 0; }
/* The first and last block of a column sit flush with it, as in print; the editor wraps each block
   (its gutter, then a wrapper that keeps its margins), so the rule reaches through both. */
.slate-column > :first-child, .slate-column > :first-child > .slate-blockWrapper > :first-child { margin-top: 0; }
.slate-column > :last-child, .slate-column > :last-child > .slate-blockWrapper > :last-child { margin-bottom: 0; }
.slate-column_group:hover .slate-column { outline: 1px dashed var(--ul-rule); outline-offset: 4px; }
/* Charts, graphs, diagrams and drawings: the figure carries print's margins, not the block around it. */
:is(.slate-barchart, .slate-plot, .slate-mermaid, .slate-drawing) { margin: 0; }
/* Code: the print box is the pre itself. */
.slate-code_block { padding: 0; }
.slate-code_block > div { margin: 0; border: 0; border-radius: 0; background: none; }
.slate-code_block pre { overflow: visible; tab-size: 2; }
/* Tables: full width, print cell padding, the theme's rules instead of the editing grid. */
.slate-table { padding: 0; margin: 1em 0; overflow: visible; }
/* While editing, the row drag handles take a narrow column left of the table; it hangs in the margin.
   Read-only tables have no such column and sit on the text column, as in print. The negative margin alone widens
   the block by that column, so the cells keep exactly the text column's width (widening the table again by the
   same amount made every row wrap differently from the PDF). */
[data-slate-editor][contenteditable="true"] .slate-table { margin-left: -0.5rem; }
/* A content-sized table (no stored column widths) is exactly as wide as the block. */
.slate-table > div.w-full { width: 100%; }
.slate-table .slate-p { margin: 0; }
/* Print's cell inset is 0.4em above and below; the editing padding is taller, which made every row taller than the PDF's. */
.slate-table :is(th, td) > div { padding-block: 0.11rem; }
.slate-table [data-prose-columns] :is(th, td) > div { padding-inline: 0.4em; }
.slate-table [data-prose-columns] .slate-p { text-wrap: pretty; }
/* The bibliography's title field is set as print sets its <h2>. */
.slate-bibliography input[aria-label="Bibliography title"] { height: auto; color: var(--ul-heading); font-family: var(--ul-heading-font); font-weight: var(--ul-heading-weight); font-size: var(--ul-h2); line-height: 1.22; }
/* Its title row stands where print's <h2> does, with the heading's margins. */
.slate-bibliography .ul-bibliography-heading { margin: var(--ul-heading-space) 0 0.45em; }
.slate-bibliography h2.ul-bibliography-title { margin: 0; }
/* The drag-handle column hangs in the margin; the table's rules start at the text column, as in print. */
.slate-table td[role="presentation"] { border: none; background: none; }
.slate-table :is(th, td)::before { border-color: transparent; }
/* While the caret is in a table its cells are outlined, so empty ones can be seen and aimed at. */
.slate-table [data-table-active] :is(th, td)::before { border: 1px solid color-mix(in srgb, var(--ul-rule) 75%, transparent); }
/* Equations */
.slate-equation { margin: 0.8em 0; }
.slate-equation > [role="button"] { padding: 0; }

/* The continuous view (no pages): one column of text, and a page break is a marked gap rather than the end of a sheet. */
&.ul-continuous .ul-body { columns: auto; }
/* On a phone a wide table scrolls sideways rather than breaking its words letter by letter. */
@media (max-width: 640px) {
  &.ul-continuous .slate-table { overflow-x: auto; }
  &.ul-continuous :is(th, td) { overflow-wrap: break-word; }
}
&.ul-continuous .slate-pagebreak { height: 1.5rem; }
/* No pages, so no page numbers: a table of contents is a list of links without dotted leaders. */
&.ul-continuous .ul-toc-leader::after { content: none; }
/* A reader (read only, share links) has nothing to do with a break, so it leaves no gap either. */
&.ul-continuous [data-slate-editor][contenteditable="false"] .slate-pagebreak { height: 0; }
&.ul-continuous [data-slate-editor][contenteditable="false"] .slate-pagebreak [data-underleaf-ui] { display: none; }
/* No page for a cover to fill: it is the document's opening, as tall as what it holds, with a rule under it before the text. */
&.ul-continuous [data-entry-page="cover"] { min-height: 0 !important; padding: 2.5em 0 2em; margin-bottom: 1.5em; border-bottom: 1px solid var(--ul-rule); }
&.ul-continuous [data-entry-page="cover"] > [data-cover-date] { margin-top: 0 !important; padding-top: 1em !important; }
&.ul-continuous .ul-cover { min-height: 0; padding-bottom: 2.5em; border-bottom: 1px solid var(--ul-rule); }
/* Page layout: space the paginator opens (see use-page-layout.ts). */
[data-pv-split] { display: flow-root; }
/* A table's header row drawn again at the top of each page the table runs on to (block-geometry.ts applyRowGaps). */
td[data-pv-head], th[data-pv-head] { position: relative; }
td[data-pv-head]::before, th[data-pv-head]::before { content: attr(data-pv-head); position: absolute; left: 0; right: 0; top: var(--pv-head-top); height: var(--pv-head-h); box-sizing: border-box; padding: 0.32em 0.6em; font-weight: 700; overflow: hidden; border-bottom: inherit; pointer-events: none; }
[data-pv-split="top"]::before { content: ""; display: block; float: none; width: auto; height: var(--pv-float-height); shape-outside: none; }
[data-pv-split]:not([data-pv-split="top"])::before { content: ""; float: left; width: 100%; height: var(--pv-float-height); shape-outside: var(--pv-float-shape); pointer-events: none; }
`

export interface SheetCssOptions {
  /** The first block keeps its top margin when a title block sits above it. */
  hasFrontMatter: boolean
  hasCover: boolean
  /** The sheet of a saved version, shown over the document's own: neither takes the other's styles. */
  version?: boolean
}

export function buildSheetCss(publishing: Partial<PublishingSettings> | undefined, options: SheetCssOptions): string {
  const parts = buildPrintCssParts((publishing ?? {}) as PublishingSettings, { hasCover: options.hasCover }, "&")
  let content = parts.content
  for (const rule of PRINT_ONLY_RULES) content = content.replace(rule, "")
  // While editing, paragraphs sit in drag wrappers, so print's `p + p` indent rule needs the wrapper spelled out.
  const indent = resolveTheme(publishing).tokens.paragraphStyle === "indented"
    ? `[data-ul-paragraph] + * > .slate-blockWrapper > ${PARAGRAPH} { text-indent: 1.5em; }`
    : ""
  // Print zeroes the first block's top margin and that of the figure or block it opens with
  // (`.ul-body > :first-child, .ul-body > div:first-child > :first-child`), never blocks further inside it.
  const firstBlock = options.hasFrontMatter
    ? ""
    : `[data-slate-editor] > :first-child, [data-slate-editor] > :first-child [data-slate-node="element"]:first-child, [data-slate-editor] > :first-child > .slate-blockWrapper > [data-slate-node="element"], [data-slate-editor] > :first-child figure:first-child { margin-top: 0; }`
  // Faces for the theme's fonts; fonts picked on single blocks come from the app's own catalog rules (src/fonts.css).
  return `${documentFontFaces(undefined, publishing).join("\n")}
.ul-sheet${options.version ? ":where([data-version])" : ":where(:not([data-version]))"} {
  ${parts.variables}
  ${parts.rootDeclarations}
  --ul-content-h: ${sheetGeometry(publishing).contentHeightPx}px;
${content}
${EDITOR_RULES}
${TOC_CSS}
${BIBLIOGRAPHY_CSS}
${indent}
${firstBlock}
}`
}

export interface SheetFront {
  /** Cover page markup, or "" when the document has none. */
  coverHtml: string
  /** Title block markup, or "". */
  frontHtml: string
}

/**
 * The cover and title block as print renders them. They come from publishing settings, not from blocks.
 * With `editableCover`, every cover field is drawn (empty ones as placeholders) and marked for editing in place.
 */
export function buildSheetFront(publishing: Partial<PublishingSettings> | undefined, options: { editableCover?: boolean; documentTitle?: string } = {}): SheetFront {
  const frontMatter = parseFrontMatter(publishing?.frontMatter)
  const cover = coverWithFrontMatter(normalizeCoverPageConfig(publishing?.coverPage), frontMatter)
  return {
    coverHtml: cover?.enabled === true ? renderCoverHtml(cover, resolveFontFamily(cover.fontFamily), { editable: options.editableCover, documentTitle: options.documentTitle }) : "",
    frontHtml: renderFrontMatterHtml(frontMatter, { afterCover: cover?.enabled === true }),
  }
}

export interface MarginBoxes {
  header?: string
  headerRight?: string
  footer?: string
  number?: string
  fontSizePt: number
}

/** What a sheet shows in its margins, following the `@page` rules of the print stylesheet. */
export function marginBoxesFor(pageIndex: number, publishing: Partial<PublishingSettings> | undefined, options: { title: string; hasCover: boolean; section?: string; blank?: boolean }): MarginBoxes {
  const settings = publishing ?? {}
  const fontSize = typeof settings.fontSize === "number" && settings.fontSize > 0 && settings.fontSize <= 72 ? settings.fontSize : 11
  const boxes: MarginBoxes = { fontSizePt: Math.max(7, fontSize - 2) }
  if ((options.hasCover && pageIndex === 0) || options.blank) return boxes
  if (settings.header === true) {
    const text = settings.headerText?.trim() ? settings.headerText.trim() : "{title}"
    // The running section is the h1 print's `string(ul-section)` shows on this page (running-sections.ts).
    const section = options.section ?? ""
    boxes.header = text.replace(/\{title\}/g, () => options.title).replace(/\{section\}/g, () => section).trim()
    if (settings.headerSection === true && section) boxes.headerRight = section
  }
  const footerText = settings.footerText?.trim()
  if (footerText && settings.footer !== false) boxes.footer = footerText
  if ((settings.pageNumbers ?? settings.maxPages !== 1) && settings.footer !== false) {
    const label = pageNumberLabel(pageIndex + 1, settings, options.hasCover)
    if (label) boxes.number = label
  }
  return boxes
}
