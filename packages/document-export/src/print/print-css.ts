import type { PublishingSettings } from "@underleaf/document-core/schema"
import { PAGE_MARGIN_MM } from "@underleaf/document-core/publishing-templates"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "../fonts"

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

export const PAPER_SIZES_MM: Readonly<Record<string, readonly [number, number]>> = {
  a4: [210, 297],
  "us-letter": [215.9, 279.4],
  legal: [215.9, 355.6],
  a3: [297, 420],
  a5: [148, 210],
  b5: [176, 250],
}

const MARGINS_MM = PAGE_MARGIN_MM

const MONO_STACK = `"JetBrains Mono", "IBM Plex Mono", "Source Code Pro", ui-monospace, monospace`
const MATH_FAMILY = "Latin Modern Math"

export interface PrintPageGeometry {
  widthMm: number
  heightMm: number
  marginMm: number
}

export function printPageGeometry(publishing: PublishingSettings): PrintPageGeometry {
  const [widthMm, heightMm] = PAPER_SIZES_MM[publishing.paperSize ?? "a4"] ?? PAPER_SIZES_MM.a4
  const marginMm = MARGINS_MM[publishing.margin ?? "normal"] ?? MARGINS_MM.normal
  return { widthMm, heightMm, marginMm }
}

/** Only `#rgb`/`#rrggbb` reach the stylesheet: publishing values are untrusted. */
function safeColor(value: unknown): string | undefined {
  return typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? value.trim() : undefined
}

function cssString(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&").replace(/[\u0000-\u001f\u007f]/g, " ")}"`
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

export function buildPrintCss(publishing: PublishingSettings, options: PrintCssOptions): string {
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  const font = resolveFontFamily(publishing.fontFamily) ?? DEFAULT_FONT_FAMILY
  const fontSize = positiveNumber(publishing.fontSize, 11, 72)
  // Typst `leading` is the gap between lines; CSS line-height is the whole line box.
  const leading = 0.8 + positiveNumber(publishing.lineSpacing, 0.65, 4)
  const accent = safeColor(publishing.accentColor)
  const linkColor = accent && accent.toLowerCase() !== "#000000" && accent.toLowerCase() !== "#000" ? accent : "#1d4ed8"
  const headingColor = accent && accent.toLowerCase() !== "#000000" && accent.toLowerCase() !== "#000" ? accent : "inherit"
  const pageNumbers = publishing.pageNumbers !== false && publishing.footer !== false
  // Typst semantics: the cover is not counted, so start and offset apply from the page after it.
  const requestedStart = Number.isSafeInteger(publishing.pageNumberStart) && (publishing.pageNumberStart ?? 1) >= 1 ? publishing.pageNumberStart! : 1
  const pageNumberStart = requestedStart + (options.hasCover ? 1 : 0)
  const pageNumberOffset = Number.isSafeInteger(publishing.pageNumberOffset) ? publishing.pageNumberOffset! : 0
  const twoColumns = publishing.columns === 2
  const marginBoxText = `font-family: ${cssString(font)}; font-size: ${Math.max(7, fontSize - 2)}pt; color: var(--ul-muted);`

  const pageRules = [
    `@page {`,
    `  size: ${widthMm}mm ${heightMm}mm;`,
    `  margin: ${marginMm}mm;`,
    publishing.header === true ? `  @top-left { content: ${cssString(options.title)}; ${marginBoxText} vertical-align: bottom; padding-bottom: 4mm; }` : "",
    pageNumbers ? `  @bottom-center { content: counter(page); ${marginBoxText} vertical-align: top; padding-top: 4mm; }` : "",
    `}`,
    // The cover is a page of its own with no running header or number.
    `@page cover { margin: ${marginMm}mm; @top-left { content: none; } @bottom-center { content: none; } }`,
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

  return `
${pageRules.filter(Boolean).join("\n")}

:root {
  /* Read by the paginator (print/paginate-pass.ts) for margin boxes and page-number slots. */
  --ul-page-number-start: ${pageNumberStart};
  --ul-page-counter-start: ${counterStart};
  --ul-ink: #1b1b1b;
  --ul-muted: #5c5f66;
  --ul-faint: #8a8d93;
  --ul-rule: #d7d8db;
  --ul-fill: #f4f4f5;
  --ul-accent: ${linkColor};
  --ul-heading: ${headingColor};
  --ul-font: ${cssString(font)}, "Latin Modern Roman", serif;
  --ul-mono: ${MONO_STACK};
  --ul-size: ${fontSize}pt;
  --ul-leading: ${leading.toFixed(3)};
  --ul-space: ${(0.62).toFixed(2)}em;
}

html {
  font-family: var(--ul-font);
  font-size: var(--ul-size);
  line-height: var(--ul-leading);
  color: var(--ul-ink);
  background: #fff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  text-rendering: optimizeLegibility;
  hyphens: ${publishing.justify === true ? "auto" : "manual"};
}
body { margin: 0; }
.ul-body { ${twoColumns ? "columns: 2; column-gap: 1.2em; column-fill: auto;" : ""} }
.ul-span-columns { column-span: all; }

/* Text */
p, .slate-p { margin: 0 0 var(--ul-space); orphans: 2; widows: 2; white-space: pre-wrap; ${publishing.justify === true ? "text-align: justify;" : ""} }
a { color: var(--ul-accent); text-decoration: none; }
strong, b { font-weight: 700; }
sup, sub { line-height: 0; }
mark { background: #fff3a3; color: inherit; padding: 0 0.1em; }
kbd { font-family: var(--ul-mono); font-size: 0.82em; border: 0.5pt solid var(--ul-rule); border-radius: 2pt; padding: 0 0.25em; }

h1, h2, h3, h4, h5, h6 {
  color: var(--ul-heading);
  font-weight: 700;
  line-height: 1.22;
  margin: 1.35em 0 0.45em;
  break-after: avoid;
  break-inside: avoid;
  white-space: pre-wrap;
}
h1 { font-size: 1.55em; ${publishing.chapterBreaks === true ? "break-before: page; margin-top: 1.5em;" : ""} }
h2 { font-size: 1.28em; }
h3 { font-size: 1.1em; }
h4 { font-size: 1em; }
h5 { font-size: 1em; font-weight: 600; font-style: italic; }
h6 { font-size: 0.92em; font-weight: 600; color: var(--ul-muted); }
.ul-body > :first-child, .ul-body > div:first-child > :first-child { margin-top: 0; }
.ul-heading-number { margin-right: 0.6em; }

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
code { font-family: var(--ul-mono); font-size: 0.86em; background: var(--ul-fill); border-radius: 2pt; padding: 0.05em 0.3em; }
pre { font-family: var(--ul-mono); font-size: 0.8em; line-height: 1.45; background: var(--ul-fill); border: 0.5pt solid var(--ul-rule); border-radius: 3pt; padding: 0.7em 0.9em; margin: 0.9em 0; white-space: pre-wrap; overflow-wrap: anywhere; }
pre code { background: none; padding: 0; font-size: 1em; border-radius: 0; }
.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-type { color: #7c3aed; }
.hljs-string, .hljs-attr, .hljs-regexp { color: #15803d; }
.hljs-number, .hljs-literal { color: #b45309; }
.hljs-comment, .hljs-quote { color: var(--ul-faint); font-style: italic; }
.hljs-title, .hljs-function, .hljs-section { color: #1d4ed8; }

/* Tables: header rows repeat on every page, rows never split. */
table { width: 100%; border-collapse: collapse; font-size: 0.94em; line-height: 1.38; margin: 0; }
caption { caption-side: top; text-align: left; font-size: 0.92em; color: var(--ul-muted); padding-bottom: 0.4em; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { min-width: 0 !important; max-width: none !important; vertical-align: top; text-align: left; padding: 0; }
th > div, td > div { padding: 0.32em 0.6em; }
th { font-weight: 700; }
table:not([data-styled]) tr:first-child > th { border-bottom: 0.9pt solid var(--ul-ink); }
table:not([data-styled]) td { border-bottom: 0.5pt solid var(--ul-rule); }
th > div > .slate-p, td > div > .slate-p, th p, td p { margin: 0; }
.ul-table { margin: 1em 0; }
.ul-table-keep { break-inside: avoid; }
caption { break-after: avoid; }

/* Figures: images, charts, drawings and diagrams stay whole. */
figure { margin: 1em auto; break-inside: avoid; text-align: center; max-width: 100%; }
figcaption { font-size: 0.9em; color: var(--ul-muted); line-height: 1.35; margin-top: 0.45em; font-style: normal !important; }
img, svg { max-width: 100%; height: auto; }
.ul-chart { width: 88%; }
/* A figure never outgrows one page: tall images scale down to the text block's height. */
figure img { max-height: ${heightMm - 2 * marginMm - 12}mm; object-fit: contain; }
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
aside[role="note"] { break-inside: avoid; border-radius: 0 3pt 3pt 0; display: grid; grid-template-columns: auto 1fr; column-gap: 0.6em; margin: 0.9em 0 !important; }
aside[role="note"] > span[aria-hidden] { margin: 0 !important; }
aside[role="note"] > :not(span[aria-hidden]) { grid-column: 2; }
aside[role="note"] > :last-child { margin-bottom: 0; }
[data-entry-kind="contact"] > div > div:last-child > span { white-space: nowrap; }

/* Columns layout block. */
.ul-columns { display: flex; gap: 1.5em; }
.ul-columns > * { flex: 1 1 0; min-width: 0; }

/* Page breaks. */
[aria-label="Page break"] { break-after: page; height: 0; }
/* Paged.js honours breaks on the next block more reliably than on an empty one. */
[aria-label="Page break"] + * { break-before: page; }

/* Cover page and front matter. */
.ul-cover { page: cover; break-after: page; display: flex; flex-direction: column; min-height: ${heightMm - 2 * marginMm - 2}mm; }
.ul-cover-centered { align-items: center; text-align: center; }
.ul-cover-title { font-size: 2.6em; font-weight: 700; line-height: 1.12; margin: 0; }
.ul-cover-subject { font-size: 1.15em; color: var(--ul-muted); margin-top: 0.6em; }
.ul-cover-college { font-size: 1.2em; font-weight: 600; }
.ul-cover-meta { color: var(--ul-muted); }
.ul-cover-rule { width: 40%; border-top: 1pt solid var(--ul-ink); margin: 1.6em 0; }
.ul-cover-centered .ul-cover-rule { margin-left: auto; margin-right: auto; width: 60%; }

.ul-front { margin-bottom: 1.6em; column-span: all; }
.ul-front-title { font-size: 1.75em; font-weight: 700; line-height: 1.15; margin: 0 0 0.3em; }
.ul-front-subtitle { font-size: 1.18em; color: var(--ul-muted); margin: 0 0 0.6em; }
.ul-front-authors { margin: 0.3em 0 0.15em; }
.ul-front-affiliations, .ul-front-date, .ul-front-contact { font-size: 0.9em; color: var(--ul-muted); }
.ul-front-abstract { margin: 1.1em 0 0; font-size: 0.95em; }
.ul-front-abstract-label { font-weight: 700; }
.ul-front-keywords { font-size: 0.92em; margin-top: 0.5em; }
`
}
