import type { PublishingSettings } from "@underleaf/document-core/schema"
import { CALLOUT_VARIANTS } from "../callout-colors"
import { COLUMN_GAP } from "../column-layout"
import { resolveTheme, themeCssDeclarations, type ResolvedTheme } from "@underleaf/document-core/theme"
import { printPageGeometry } from "../page-geometry"

/**
 * The print design system: one stylesheet, driven by publishing settings,
 * that turns the static block HTML into finished pages. Everything is plain
 * CSS Paged Media (`@page`, margin boxes, `break-*`), so Chromium's native
 * print and the Paged.js paginator read the same rules.
 *
 * Taste rules: one text font plus a mono, a restrained gray scale, one accent
 * color (links, rules under table headers), generous but even vertical
 * rhythm, nothing that only looks right on screen.
 */

export { PAPER_SIZES_MM, printPageGeometry, type PrintPageGeometry } from "../page-geometry"

const MATH_FAMILY = "Latin Modern Math"

/** Only `#rgb`/`#rrggbb` reach the stylesheet: publishing values are untrusted. */
function safeColor(value: unknown): string | undefined {
  return typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? value.trim() : undefined
}

function cssString(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&").replace(/[\u0000-\u001f\u007f]/g, " ")}"`
}

/** A diagonal, translucent word as an SVG page background (text is escaped to letters, digits and spaces). */
/** The watermark as a page-sized SVG, also drawn on the editor's sheets. */
export function watermarkDataUri(text: string): string {
  const safe = text.replace(/[^\p{L}\p{N} ]/gu, "")
  const size = Math.min(150, Math.max(40, Math.floor(1000 / Math.max(safe.length, 4))))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" preserveAspectRatio="none"><text x="105" y="148" text-anchor="middle" dominant-baseline="middle" transform="rotate(-45 105 148)" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${size / 6}" fill="#000" fill-opacity="0.07">${safe}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** The color a full-bleed cover paints its whole page with, or undefined when the cover sits inside the margins. */
export function coverFullBleedColor(publishing: Pick<PublishingSettings, "coverFullBleed" | "coverBackground">, hasCover: boolean): string | undefined {
  return hasCover && publishing.coverFullBleed === true ? (safeColor(publishing.coverBackground) ?? "#16181d") : undefined
}

function coverTextOn(hex: string): string {
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(full.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1b1b1b" : "#ffffff"
}

function positiveNumber(value: unknown, fallback: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max ? value : fallback
}

export interface PrintCssOptions {
  /** Shown in the running header when `publishing.header` is on. */
  title: string
  /** True when the document opens with a cover page (its own unnumbered page). */
  hasCover: boolean
}

/**
 * The stylesheet in pieces, so the editor's page view can scope the same
 * rules to its sheet instead of the whole document (see
 * src/features/page-view/sheet-css.ts). `root` is the selector that carries
 * custom properties declared by the content rules.
 */
export interface PrintCssParts {
  /** `@page` rules and page counters: print only. */
  page: string
  /** Custom property declarations for the root element. */
  variables: string
  /** Declarations the root element carries (font, color, hyphenation). */
  rootDeclarations: string
  /** Every content rule (text, tables, figures, math, front matter). */
  content: string
}

export function buildPrintCss(publishing: PublishingSettings, options: PrintCssOptions): string {
  const parts = buildPrintCssParts(publishing, options)
  return `
${parts.page}

:root {
  ${parts.variables}
}

html {
  ${parts.rootDeclarations}
}
body { margin: 0; }
${parts.content}`
}

/**
 * Number a page shows ("" before numbering starts), the paginator's rule
 * (`paginate-pass.ts`) written out: physical page - start + 1 + offset,
 * where the cover is not counted. `physical` is 1-based.
 */
export function pageNumberLabel(physical: number, publishing: Pick<PublishingSettings, "pageNumberStart" | "pageNumberOffset">, hasCover: boolean): string {
  const requestedStart = Number.isSafeInteger(publishing.pageNumberStart) && (publishing.pageNumberStart ?? 1) >= 1 ? publishing.pageNumberStart! : 1
  const start = requestedStart + (hasCover ? 1 : 0)
  const offset = Number.isSafeInteger(publishing.pageNumberOffset) ? publishing.pageNumberOffset! : 0
  return physical >= start ? String(physical - start + 1 + offset) : ""
}

export function buildPrintCssParts(publishing: PublishingSettings, options: PrintCssOptions, root = ":root"): PrintCssParts {
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  // Colors, fonts and spacing come only from the theme tokens (theme.ts); there is no raw CSS input.
  const theme = resolveTheme(publishing)
  const fontSize = positiveNumber(publishing.fontSize, 11, 72)
  // lineSpacing is the gap between lines (as Typst's `leading` was); CSS line-height is the whole line box.
  const leading = 0.8 + positiveNumber(publishing.lineSpacing, 0.65, 4)
  const pageNumbers = publishing.pageNumbers !== false && publishing.footer !== false
  // The cover is not counted, so start and offset apply from the page after it.
  const requestedStart = Number.isSafeInteger(publishing.pageNumberStart) && (publishing.pageNumberStart ?? 1) >= 1 ? publishing.pageNumberStart! : 1
  const pageNumberStart = requestedStart + (options.hasCover ? 1 : 0)
  const pageNumberOffset = Number.isSafeInteger(publishing.pageNumberOffset) ? publishing.pageNumberOffset! : 0
  const twoColumns = publishing.columns === 2
  const section = (text: string) => text.replace(/\{section\}/g, "\u0001").split(/(\{title\}|\u0001)/).filter(Boolean)
  // Content list for a margin box: literal text, the title, or the running section (Paged.js string-set).
  const headerContent = (text: string) => section(text).map((part) => (part === "{title}" ? cssString(options.title) : part === "\u0001" ? "string(ul-section)" : cssString(part))).join(" ")
  const headerText = publishing.headerText?.trim() ? publishing.headerText.trim() : "{title}"
  const footerText = publishing.footerText?.trim()
  const watermark = publishing.watermark?.trim().slice(0, 24).toUpperCase()
  const coverBg = coverFullBleedColor(publishing, options.hasCover)
  const marginBoxText = `font-family: var(--ul-font); font-size: ${Math.max(7, fontSize - 2)}pt; color: var(--ul-muted);`

  const pageRules = [
    `@page {`,
    `  size: ${widthMm}mm ${heightMm}mm;`,
    `  margin: ${marginMm}mm;`,
    publishing.header === true ? `  @top-left { content: ${headerContent(headerText)}; ${marginBoxText} vertical-align: bottom; padding-bottom: 4mm; }` : "",
    publishing.header === true && publishing.headerSection === true ? `  @top-right { content: string(ul-section); ${marginBoxText} vertical-align: bottom; padding-bottom: 4mm; }` : "",
    footerText && publishing.footer !== false ? `  @bottom-left { content: ${cssString(footerText)}; ${marginBoxText} vertical-align: top; padding-top: 4mm; }` : "",
    watermark ? `  background: url("${watermarkDataUri(watermark)}") center / 100% 100% no-repeat;` : "",
    pageNumbers ? `  @bottom-center { content: counter(page); ${marginBoxText} vertical-align: top; padding-top: 4mm; }` : "",
    `}`,
    // The cover is a page of its own with no running header or number.
    `@page cover { margin: ${coverBg ? 0 : marginMm}mm; @top-left { content: none; } @top-right { content: none; } @bottom-left { content: none; } @bottom-center { content: none; }${coverBg ? ` background: ${coverBg};` : ""} }`,
  ]
  // Shown number = physical page - start + 1 + offset; pages before the start show none.
  const counterStart = pageNumberOffset - pageNumberStart + 1
  if (pageNumbers && counterStart !== 0) {
    // Native print counts from the document's page counter.
    pageRules.push(`html { counter-reset: page ${counterStart}; }`)
  }
  if (pageNumbers && pageNumberStart > 1) {
    for (let page = 1; page < Math.min(pageNumberStart, 50); page += 1) {
      pageRules.push(`@page :nth(${page}) { @bottom-center { content: none; } }`)
    }
  }

  const page = pageRules.filter(Boolean).join("\n")
  const variables = `/* Read by the paginator (print/paginate-pass.ts) for margin boxes and page-number slots. */
  --ul-page-number-start: ${pageNumberStart};
  --ul-page-counter-start: ${counterStart};
  ${themeCssDeclarations(theme)}
  --ul-size: ${fontSize}pt;
  --ul-leading: ${leading.toFixed(3)};`
  const rootDeclarations = `font-family: var(--ul-font);
  font-size: var(--ul-size);
  line-height: var(--ul-leading);
  color: var(--ul-ink);
  background: var(--ul-bg);
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  text-rendering: optimizeLegibility;
  hyphens: ${publishing.justify === true ? "auto" : "manual"};`
  const content = `.ul-body { ${twoColumns ? "columns: 2; column-gap: 1.2em; column-fill: auto;" : ""} }
.ul-span-columns { column-span: all; }

/* Text */
p, .slate-p { margin: 0 0 var(--ul-space); orphans: 2; widows: 2; white-space: pre-wrap; ${publishing.justify === true ? "text-align: justify;" : ""} }
a { color: var(--ul-accent); text-decoration: none; }
strong, b { font-weight: 700; }
sup, sub { line-height: 0; }
mark { background: var(--ul-mark); color: inherit; padding: 0 0.1em; }
kbd { font-family: var(--ul-mono); font-size: 0.82em; border: 0.5pt solid var(--ul-rule); border-radius: calc(var(--ul-radius) * 0.7); padding: 0 0.25em; }

h1, h2, h3, h4, h5, h6 {
  color: var(--ul-heading);
  font-family: var(--ul-heading-font);
  font-weight: var(--ul-heading-weight);
  line-height: 1.22;
  margin: var(--ul-heading-space) 0 0.45em;
  break-after: avoid;
  break-inside: avoid;
  white-space: pre-wrap;
}
h1 { string-set: ul-section content(text); font-size: var(--ul-h1); ${publishing.chapterBreaks === true ? "break-before: page; margin-top: 1.5em;" : ""} }
h2 { font-size: var(--ul-h2); }
h3 { font-size: var(--ul-h3); }
h4 { font-size: var(--ul-h4); }
h5 { font-size: var(--ul-h5); font-style: italic; }
h6 { font-size: var(--ul-h6); color: var(--ul-muted); }
h4, h5, h6 { color: ${theme.tokens.headingColor === "accent" ? "var(--ul-ink)" : "var(--ul-heading)"}; }
${headingStyleCss(theme)}
${theme.tokens.headingCase === "small-caps" ? "h1, h2, h3 { font-variant-caps: small-caps; }" : ""}
${paragraphStyleCss(theme)}
.ul-body > :first-child, .ul-body > div:first-child > :first-child { margin-top: 0; }
.ul-heading-number { margin-right: 0.3em; }

/* Lists: the static HTML wraps every list item in its own list element. */
/* Each item is a paragraph holding a one-item list indented by its level (24px a level). */
ul, ol { margin: 0; padding-left: 0; }
/* No commas inside :has(): Paged.js splits selector lists on every comma. */
.slate-p:has(> ul), .slate-p:has(> ol) { margin-bottom: 0.2em; }
.slate-p:has(> ul) + :not(:has(> ul)):not(:has(> ol)), .slate-p:has(> ol) + :not(:has(> ul)):not(:has(> ol)) { margin-top: calc(var(--ul-space) * 0.8); }
li { margin: 0.1em 0; }
li > .slate-p, li > p { margin: 0; }
li::marker { color: var(--ul-muted); }

blockquote { margin: 0.9em 0; padding: 0.1em 0 0.1em 1em; border-left: 2pt solid var(--ul-rule); color: var(--ul-muted); }
hr { border: none; border-top: 0.6pt solid var(--ul-rule); margin: 1.2em 0; }

/* Code */
code { font-family: var(--ul-mono); font-size: 0.86em; background: var(--ul-fill); border-radius: calc(var(--ul-radius) * 0.7); padding: 0.05em 0.3em; }
pre { font-family: var(--ul-mono); font-size: 0.8em; line-height: 1.45; background: var(--ul-fill); border: 0.5pt solid var(--ul-rule); border-radius: var(--ul-radius); padding: 0.7em 0.9em; margin: 0.9em 0; white-space: pre-wrap; overflow-wrap: anywhere; }
pre code { background: none; padding: 0; font-size: 1em; border-radius: 0; }
${syntaxCss(theme)}

/* Tables: header rows repeat on every page, rows never split. */
table { width: 100%; border-collapse: collapse; font-size: 0.94em; line-height: 1.38; margin: 0; }
caption { caption-side: top; text-align: left; font-size: 0.92em; color: var(--ul-muted); padding-bottom: 0.4em; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { min-width: 0 !important; max-width: none !important; vertical-align: top; text-align: left; padding: 0; }
th > div, td > div { padding: 0.32em 0.6em; }
th { font-weight: 700; }
${tableStyleCss(theme)}
th > div > .slate-p, td > div > .slate-p, th p, td p { margin: 0; }
.ul-table { margin: 1em 0; }
.ul-table-keep { break-inside: avoid; }
caption { break-after: avoid; }

/* Figures: images, charts, drawings and diagrams stay whole. */
figure { margin: 1em auto; break-inside: avoid; text-align: center; max-width: 100%; }
figcaption { font-size: 0.9em; color: var(--ul-muted); line-height: 1.35; margin-top: 0.45em; font-style: normal !important; }
img, svg { max-width: 100%; height: auto; }
/* A block, as in the editor: an inline image leaves descender room under itself, above the caption. */
figure img { display: block; margin: 0 auto; border-radius: var(--ul-radius); }
/* Charts and graphs fill the text width unless resized, as in the editor. */
.ul-chart { width: 100%; }
/* A figure never outgrows one page: tall images scale down to the text block's height. */
figure img { max-height: ${heightMm - 2 * marginMm - 12}mm; object-fit: contain; }
.ul-diagram > svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.ul-diagram-sized > svg { width: 100%; }
.ul-chart-svg > svg { display: block; width: 100%; height: auto; }
details { display: none; }
video, audio, iframe { display: none; }

/* Math: KaTeX HTML with KaTeX's fonts; MathML only as a fallback. */
math { font-family: ${cssString(MATH_FAMILY)}, math; }
.katex { font-size: 1.1em; text-rendering: auto; }
.katex-display { margin: 0; }
.ul-equation-body .katex-display > .katex { white-space: nowrap; }
.ul-equation { display: flex; align-items: center; margin: 0.8em 0; break-inside: avoid; }
.ul-equation-body { flex: 1; text-align: center; overflow-x: hidden; }
.ul-equation-number { flex: none; min-width: 2.5em; text-align: right; font-style: normal; }
.ul-equation-caption { text-align: center; font-size: 0.9em; color: var(--ul-muted); }

/* Theorem-like blocks and record blocks. */
.theorem { break-inside: avoid-page; margin: 0.9em 0 !important; }
/* Run-in header, as in amsthm: "Theorem 1 (Title). Text…" */
.theorem > [data-theorem-header] { display: inline; margin-right: 0.35em; }
.theorem > [data-theorem-header] + .slate-p, .theorem > [data-theorem-header] + p { display: inline; }
.theorem > [data-theorem-header] + .slate-p::after { content: ""; display: block; margin-bottom: var(--ul-space); }
.theorem > [data-theorem-qed] { margin-top: calc(var(--ul-leading) * -1em - var(--ul-space)); }
.entry { break-inside: avoid; }
.ul-entry-section { margin-top: 0; }
aside[role="note"] { break-inside: avoid; border-radius: 0 var(--ul-radius) var(--ul-radius) 0; display: grid; grid-template-columns: auto 1fr; column-gap: 0.6em; margin: 0.9em 0 !important; }
${calloutCss(theme, root)}
aside[role="note"] > span[aria-hidden] { margin: 0 !important; }
aside[role="note"] > :not(span[aria-hidden]) { grid-column: 2; }
aside[role="note"] > :last-child { margin-bottom: 0; }
[data-entry-kind="contact"] > div > div:last-child > span { white-space: nowrap; }

/* Side-by-side block: each column's share comes from its stored width (column-layout.ts). */
.ul-columns { display: flex; gap: ${COLUMN_GAP}; }
.ul-columns > * { flex: 1 1 0%; min-width: 0; }
.ul-columns > * > :first-child { margin-top: 0; }
.ul-columns > * > :last-child { margin-bottom: 0; }

/* Page breaks. */
[aria-label="Page break"] { break-after: page; height: 0; }
/* Paged.js honours breaks on the next block more reliably than on an empty one. */
[aria-label="Page break"] + * { break-before: page; }

/* Cover page and front matter. */
.ul-cover { page: cover; break-after: page; display: flex; flex-direction: column; ${coverBg ? `box-sizing: border-box; padding: ${marginMm}mm; min-height: ${heightMm - 1}mm; color: ${coverTextOn(coverBg)};` : `min-height: ${heightMm - 2 * marginMm - 2}mm;`} }
${coverBg ? `.ul-cover .ul-cover-subject, .ul-cover .ul-cover-meta { color: inherit; opacity: 0.75; } .ul-cover .ul-cover-rule { border-top-color: currentColor; }` : ""}
.ul-cover-centered { align-items: center; text-align: center; }
.ul-cover-title { font-family: var(--ul-heading-font); color: var(--ul-heading); font-size: 2.6em; font-weight: var(--ul-heading-weight); line-height: 1.12; margin: 0; }
.ul-cover-subject { font-size: 1.15em; color: var(--ul-muted); margin-top: 0.6em; }
.ul-cover-college { font-size: 1.2em; font-weight: 600; }
.ul-cover-meta { color: var(--ul-muted); }
.ul-cover-rule { width: 40%; border-top: 1pt solid var(--ul-ink); margin: 1.6em 0; }
.ul-cover-logo { display: block; flex: none; max-width: 60mm; max-height: 30mm; width: auto; height: auto; object-fit: contain; }
.ul-cover-centered .ul-cover-logo { margin-left: auto; margin-right: auto; }
.ul-cover-centered .ul-cover-rule { margin-left: auto; margin-right: auto; width: 60%; }

.ul-front { margin-bottom: 1.6em; column-span: all; }
.ul-front-title { font-family: var(--ul-heading-font); color: var(--ul-heading); font-size: 1.75em; font-weight: var(--ul-heading-weight); line-height: 1.15; margin: 0 0 0.3em; }
.ul-front-subtitle { font-size: 1.18em; color: var(--ul-muted); margin: 0 0 0.6em; }
.ul-front-authors { margin: 0.3em 0 0.15em; }
.ul-front-affiliations, .ul-front-date, .ul-front-contact { font-size: 0.9em; color: var(--ul-muted); }
.ul-front-abstract { margin: 1.1em 0 0; font-size: 0.95em; }
.ul-front-abstract-label { font-weight: 700; }
.ul-front-keywords { font-size: 0.92em; margin-top: 0.5em; }
`
  return { page, variables, rootDeclarations, content }
}

/** Heading decoration from the `headingStyle` token. */
function headingStyleCss(theme: ResolvedTheme): string {
  switch (theme.tokens.headingStyle) {
    case "rule":
      return `h1, h2 { padding-bottom: 0.22em; border-bottom: 0.6pt solid var(--ul-rule); }`
    case "bar":
      return `h2::before { content: ""; display: block; width: 1.6em; height: 2.2pt; border-radius: 1pt; background: var(--ul-accent); margin-bottom: 0.45em; }`
    default:
      return ""
  }
}

/** Indented paragraphs: no gap between paragraphs, a first-line indent on each one that follows another. List items keep their own spacing. */
function paragraphStyleCss(theme: ResolvedTheme): string {
  if (theme.tokens.paragraphStyle !== "indented") return ""
  const paragraph = `.slate-p:not([class*="slate-listStyleType-"]):not(:has(> ul)):not(:has(> ol))`
  return `p, .slate-p { margin-bottom: 0; }
p + p, ${paragraph} + ${paragraph} { text-indent: 1.5em; }`
}

/** Table look from the `tableStyle` token. Tables an author colored by hand (data-styled) keep their own borders. */
function tableStyleCss(theme: ResolvedTheme): string {
  const header = `table:not([data-styled]) tr:first-child > th { border-bottom: 0.9pt solid var(--ul-ink); }`
  switch (theme.tokens.tableStyle) {
    case "lined":
      return `${header}
table:not([data-styled]) { border-top: 0.9pt solid var(--ul-ink); border-bottom: 0.9pt solid var(--ul-ink); }
table:not([data-styled]) td { border-bottom: 0.5pt solid var(--ul-rule); }
table:not([data-styled]) tr:last-child > td { border-bottom: none; }`
    case "striped":
      return `table:not([data-styled]) tr:first-child > th { border-bottom: 1.2pt solid var(--ul-accent); }
table:not([data-styled]) tbody tr:nth-child(even) > td { background: var(--ul-fill); }
table:not([data-styled]) td > div, table:not([data-styled]) th > div { padding: 0.4em 0.7em; }`
    case "grid":
      return `table:not([data-styled]) th, table:not([data-styled]) td { border: 0.5pt solid var(--ul-rule); }
table:not([data-styled]) th { background: var(--ul-fill); }`
    default:
      return `${header}
table:not([data-styled]) td { border-bottom: 0.5pt solid var(--ul-rule); }`
  }
}

/** Code highlighting tuned for light or dark pages. */
function syntaxCss(theme: ResolvedTheme): string {
  const colors = theme.dark
    ? { keyword: "#c4b5fd", string: "#86efac", number: "#fcd34d", title: "#93c5fd" }
    : { keyword: "#7c3aed", string: "#15803d", number: "#b45309", title: "#1d4ed8" }
  return `.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-type { color: ${colors.keyword}; }
.hljs-string, .hljs-attr, .hljs-regexp { color: ${colors.string}; }
.hljs-number, .hljs-literal { color: ${colors.number}; }
.hljs-comment, .hljs-quote { color: var(--ul-faint); font-style: italic; }
.hljs-title, .hljs-function, .hljs-section { color: ${colors.title}; }
[data-highlight="off"] [class*="hljs-"] { color: inherit; font-style: inherit; font-weight: inherit; }`
}

/** Callout tints: the light palette on light pages, the same hues mixed into the surface on dark ones. */
function calloutCss(theme: ResolvedTheme, root: string): string {
  if (!theme.dark) return ""
  const vars = Object.entries(CALLOUT_VARIANTS).map(([variant, palette]) =>
    `--ul-callout-${variant}-fill: color-mix(in srgb, ${palette.accent} 16%, ${theme.bg}); --ul-callout-${variant}-accent: ${palette.accent};`)
  return `${root} { ${vars.join(" ")} }`
}
