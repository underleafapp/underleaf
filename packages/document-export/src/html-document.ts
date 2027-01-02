import escapeHtml from "escape-html"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { resolveTheme, type ResolvedTheme } from "@underleaf/document-core/theme"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "./fonts"
import { buildPrintCssParts, coverFullBleedColor, printPageGeometry, watermarkDataUri } from "./print/print-css"
import { CALLOUT_VARIANTS } from "./callout-colors"
import { BIBLIOGRAPHY_CSS } from "./print/page-features/bibliography-css"
import { TOC_CSS } from "./print/toc"

export interface PlateToHtmlDocumentOptions {
  title?: string
  fontFamily?: string
  fontCss?: string
  /** Document publishing settings used for theme tokens, typography, page geometry, and print layout. */
  publishing?: Partial<PublishingSettings>
  /** Cover page + front matter HTML placed before `.ul-body` so multi-column layouts never wrap it. */
  frontHtml?: string
  /** True when the document opens with a cover page. */
  hasCover?: boolean
  /** True when the document opens with a front-matter title block. */
  hasFrontMatter?: boolean
  /** Plain-text summary for `<meta name="description">`. */
  description?: string
  /** Author name(s) for `<meta name="author">`. */
  author?: string
}

const MM_TO_PX = 96 / 25.4
const CONTENT_CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: https: http:; media-src data: https: http:; base-uri 'none'; form-action 'none'"

function cssString(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&").replace(/[\u0000-\u001f\u007f]/g, " ")}"`
}

/** Complete highlight.js token palette matched to the document surface. */
function richSyntaxCss(theme: ResolvedTheme): string {
  const c = theme.dark
    ? {
        keyword: "#ff7b72",
        title: "#d2a8ff",
        attr: "#79c0ff",
        string: "#a5d6ff",
        builtin: "#ffa657",
        comment: "#8b949e",
        name: "#7ee787",
        bullet: "#f2cc60",
        addBg: "rgba(46, 160, 67, 0.2)",
        addFg: "#aff5b4",
        delBg: "rgba(248, 81, 73, 0.2)",
        delFg: "#ffdcd7",
      }
    : {
        keyword: "#cf222e",
        title: "#8250df",
        attr: "#0550ae",
        string: "#0a3069",
        builtin: "#953800",
        comment: "#6e7781",
        name: "#116329",
        bullet: "#735c0f",
        addBg: "#dafbe1",
        addFg: "#116329",
        delBg: "#ffebe9",
        delFg: "#82071e",
      }
  return `
.hljs-keyword, .hljs-doctag, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-variable.language_ { color: ${c.keyword}; }
.hljs-title, .hljs-title.class_, .hljs-title.class_.inherited__, .hljs-title.function_ { color: ${c.title}; }
.hljs-attr, .hljs-attribute, .hljs-literal, .hljs-meta, .hljs-number, .hljs-operator, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id, .hljs-variable { color: ${c.attr}; }
.hljs-regexp, .hljs-string, .hljs-meta .hljs-string { color: ${c.string}; }
.hljs-built_in, .hljs-symbol { color: ${c.builtin}; }
.hljs-comment, .hljs-code, .hljs-formula { color: ${c.comment}; font-style: italic; }
.hljs-name, .hljs-quote, .hljs-selector-tag, .hljs-selector-pseudo { color: ${c.name}; }
.hljs-bullet { color: ${c.bullet}; }
.hljs-section { color: ${c.attr}; font-weight: 700; }
.hljs-strong { font-weight: 700; }
.hljs-emphasis { font-style: italic; }
.hljs-addition { background: ${c.addBg}; color: ${c.addFg}; }
.hljs-deletion { background: ${c.delBg}; color: ${c.delFg}; }
[data-highlight="off"] [class*="hljs-"] { color: inherit; font-style: inherit; font-weight: inherit; }`
}

/** CSS `@page` running headers/footers when enabled in publishing settings. */
function printMarginBoxes(publishing: Partial<PublishingSettings>, title: string, hasCover: boolean): string {
  const header = publishing.header === true
  const footerDisabled = publishing.footer === false
  const footerText = publishing.footerText?.trim() ?? ""
  const showPageNumbers = publishing.pageNumbers ?? publishing.maxPages !== 1
  const footer = !footerDisabled && (Boolean(footerText) || showPageNumbers)
  if (!header && !footer) return ""
  const rawHeader = (publishing.headerText?.trim() || "{title}").replace(/\{title\}/g, title).trim()
  const headerContent = rawHeader.includes("{section}")
    ? rawHeader.split(/\{section\}/g).map((part) => cssString(part)).join(" string(ul-section) ")
    : cssString(rawHeader)
  const headerFallback = cssString(rawHeader.replace(/\{section\}/g, "").trim())
  const headerDeclarations = headerContent === headerFallback
    ? `content: ${headerContent};`
    : `content: ${headerFallback}; content: ${headerContent};`
  const headerRight = publishing.headerSection ? `string(ul-section)` : `""`
  const footerLeft = footerText ? cssString(footerText) : `""`
  const footerRight = showPageNumbers ? `counter(page)` : `""`
  const coverReset = hasCover ? `
@page cover {
  @top-left { content: none; }
  @top-right { content: none; }
  @bottom-left { content: none; }
  @bottom-right { content: none; }
}` : ""
  return `${coverReset}
@page {
  ${header ? `@top-left { ${headerDeclarations} font-size: 8.5pt; color: var(--ul-faint); vertical-align: bottom; padding-bottom: 4mm; }
  @top-right { content: ${headerRight}; font-size: 8.5pt; color: var(--ul-faint); vertical-align: bottom; padding-bottom: 4mm; }` : ""}
  ${footer ? `@bottom-left { content: ${footerLeft}; font-size: 8.5pt; color: var(--ul-faint); vertical-align: top; padding-top: 4mm; }
  @bottom-right { content: ${footerRight}; font-size: 8.5pt; color: var(--ul-faint); vertical-align: top; padding-top: 4mm; font-variant-numeric: tabular-nums; }` : ""}
}`
}

/**
 * Wraps a body HTML fragment into a self-contained, theme-faithful, print-ready
 * standalone HTML document with zero JavaScript.
 */
export function wrapHtmlDocument(bodyHtml: string, options: PlateToHtmlDocumentOptions = {}): string {
  const title = options.title || "Document"
  const publishing = (options.publishing ?? {}) as PublishingSettings
  const theme = resolveTheme(publishing)
  const hasCover = options.hasCover === true || bodyHtml.includes('class="ul-cover') || bodyHtml.includes('data-entry-page="cover"') || (options.frontHtml?.includes('class="ul-cover') ?? false)
  const hasFrontMatter = options.hasFrontMatter === true || bodyHtml.includes('class="ul-front"') || (options.frontHtml?.includes('class="ul-front"') ?? false)
  const { widthMm, heightMm, marginMm } = printPageGeometry(publishing)
  const coverBg = coverFullBleedColor(publishing, hasCover)
  const parts = buildPrintCssParts(publishing, { hasCover }, ":root")
  // Persisted font values are untrusted document data. Only emit a family
  // from the bundled catalog; never interpolate arbitrary CSS into <style>.
  const explicitFont = options.fontFamily ? (resolveFontFamily(options.fontFamily) ?? DEFAULT_FONT_FAMILY) : undefined
  const bodyFontLine = explicitFont ? `\n      font-family: "${escapeHtml(explicitFont)}";` : ""
  const docMaxWidth = Math.max(680, Math.min(860, Math.round(widthMm * MM_TO_PX)))
  const watermarkText = typeof publishing.watermark === "string" ? publishing.watermark.trim() : ""
  const watermarkLayer = watermarkText
    ? `\n<div class="ul-watermark" aria-hidden="true" style="background-image:url('${watermarkDataUri(watermarkText)}')"></div>`
    : ""
  const safeFontCss = (options.fontCss ?? "").replace(/<\/style/gi, "<\\/style")
  const metaTags = [
    `<meta charset="UTF-8">`,
    `<meta http-equiv="Content-Security-Policy" content="${CONTENT_CSP}">`,
    `<meta name="referrer" content="no-referrer">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
    `<meta name="color-scheme" content="${theme.dark ? "dark" : "light"}">`,
    `<meta name="theme-color" content="${theme.bg}">`,
    options.author?.trim() ? `<meta name="author" content="${escapeHtml(options.author.trim())}">` : "",
    options.description?.trim() ? `<meta name="description" content="${escapeHtml(options.description.trim().slice(0, 300))}">` : "",
    `<meta name="generator" content="Underleaf">`,
  ].filter(Boolean).join("\n  ")

  const frontBlock = options.frontHtml ?? ""
  const hasSeparateFront = frontBlock.length > 0
  const bodyContent = hasSeparateFront
    ? `${frontBlock}\n<div class="ul-body">\n${bodyHtml}\n</div>`
    : `<div class="ul-body">\n${bodyHtml}\n</div>`

  const twoColumns = publishing.columns === 2
  const firstTopRule = hasFrontMatter ? "" : ".ul-body > :first-child { margin-top: 0; }"
  const printMarginCss = printMarginBoxes(publishing, title, hasCover)

  return `<!DOCTYPE html>
<html lang="en"${theme.dark ? ' data-theme="dark"' : ""}>
<head>
  ${metaTags}
  <title>${escapeHtml(title)}</title>
  <style>
${safeFontCss ? `${safeFontCss}\n` : ""}:root {
  ${parts.variables}
  --ul-rule-strong: color-mix(in srgb, var(--ul-ink) 32%, var(--ul-bg));
  --ul-font-fallbacks: ${theme.serifBody ? `"Latin Modern Roman", Georgia, "Times New Roman", serif` : `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`};
  --ul-mono-fallbacks: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
*, *::before, *::after { box-sizing: border-box; }
html {
  scroll-behavior: smooth;
  -webkit-text-size-adjust: 100%;
  background: var(--ul-bg);
  color-scheme: ${theme.dark ? "dark" : "light"};
}
body {
  margin: 0;
  padding: clamp(1.75rem, 5vw, 4rem) clamp(1.15rem, 4.5vw, 3rem) clamp(3.5rem, 7vw, 5.5rem);
  ${parts.rootDeclarations}${bodyFontLine}
  overflow-wrap: break-word;
  -webkit-font-smoothing: antialiased;
}
::selection { background: var(--ul-accent-soft); color: var(--ul-ink); }
[id] { scroll-margin-top: 1.75rem; }
.ul-document {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: ${docMaxWidth}px;
  margin: 0 auto;
}
${parts.content}
${TOC_CSS}
${BIBLIOGRAPHY_CSS}

/* --- Web typography & component refinements --- */
${twoColumns ? `.ul-body { columns: auto; }
@media (min-width: 760px) { .ul-body { columns: 2; column-gap: 2em; column-fill: auto; } }` : ""}
${firstTopRule}
p, .slate-p { text-wrap: pretty; }
h1, h2, h3, h4, h5, h6 { text-wrap: balance; }
a { color: var(--ul-accent); text-decoration: none; text-underline-offset: 0.18em; }
a:hover { text-decoration: underline; }
a:focus-visible { outline: 2px solid var(--ul-accent); outline-offset: 2px; border-radius: 2px; }
mark { border-radius: 0.18em; padding: 0.05em 0.18em; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
kbd {
  font-family: var(--ul-mono);
  font-size: 0.82em;
  background: var(--ul-fill);
  border: 1px solid var(--ul-rule);
  border-bottom-width: 2px;
  border-radius: calc(var(--ul-radius) * 0.7 + 1px);
  padding: 0.08em 0.38em;
}
blockquote {
  margin: 1.1em 0;
  padding: 0.45em 0 0.45em 1.1em;
  border-left: 3px solid var(--ul-rule-strong);
  color: var(--ul-muted);
}
blockquote > :first-child { margin-top: 0; }
blockquote > :last-child { margin-bottom: 0; }
hr { border: none; border-top: 1px solid var(--ul-rule); margin: 1.6em 0; }
.slate-hr > div { padding: 0.6em 0; }

/* Code blocks */
.slate-code_block { margin: 1.1em 0; }
.ul-code-wrap {
  position: relative;
  background: var(--ul-fill);
  border: 1px solid var(--ul-rule);
  border-radius: calc(var(--ul-radius) + 2px);
  overflow: hidden;
}
.ul-code-header {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  padding: 0.35em 0.85em;
  border-bottom: 1px solid var(--ul-rule);
  background: color-mix(in srgb, var(--ul-ink) 3%, var(--ul-fill));
}
.ul-code-lang {
  font-family: var(--ul-mono);
  font-size: 0.72em;
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ul-muted);
  user-select: none;
}
.ul-code-wrap pre {
  margin: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 0.95em 1.15em;
  overflow-x: auto;
  white-space: pre;
  overflow-wrap: normal;
  tab-size: 2;
  font-size: 0.84em;
  line-height: 1.52;
}
.slate-code_line { display: block; min-height: 1.52em; }
${richSyntaxCss(theme)}

/* Lists & tasks */
.slate-p.ul-list-item { margin-bottom: 0.22em; }
.ul-list-item ul, .ul-list-item ol { margin: 0; }
.ul-todo-item { list-style: none; }
.ul-todo-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 1.1em;
  margin-top: 0.05em;
  color: var(--ul-accent);
  font-size: 1em;
  line-height: 1.4;
}
.ul-todo-done { text-decoration: line-through; color: var(--ul-muted) !important; }

/* Callouts */
.slate-callout, aside[role="note"] {
  margin: 1.1em 0 !important;
  padding: 0.85em 1.05em !important;
  border-radius: 0 calc(var(--ul-radius) + 1px) calc(var(--ul-radius) + 1px) 0 !important;
  break-inside: avoid;
}
.slate-callout p:first-child, .slate-callout .slate-p:first-child { margin-top: 0; }
.slate-callout p:last-child, .slate-callout .slate-p:last-child { margin-bottom: 0; }
${theme.dark ? Object.keys(CALLOUT_VARIANTS).map((variant) => `.slate-callout[data-callout-variant="${variant}"]:not([data-custom-bg]) { background-color: var(--ul-callout-${variant}-fill) !important; border-left-color: var(--ul-callout-${variant}-accent) !important; }`).join("\n") : ""}

/* Toggles */
.slate-toggle { display: flex; align-items: flex-start; gap: 0.4em; margin: 0.4em 0; }
.ul-toggle-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 1.2em; height: 1.4em; color: var(--ul-muted); }
.ul-toggle-icon svg { width: 1em; height: 1em; }
.ul-toggle-content { flex: 1; min-width: 0; }

/* Columns */
.slate-column_group { margin: 1em 0; }
.slate-column > :first-child { margin-top: 0; }
.slate-column > :last-child { margin-bottom: 0; }
@media (max-width: 600px) {
  .slate-column_group > div { flex-direction: column !important; gap: 1em !important; }
  .slate-column { flex: 1 1 auto !important; width: 100% !important; }
}

/* Tables */
.ul-table, .slate-table { margin: 1.25em 0; overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch; }
th > div, td > div { padding: 0.42em 0.68em; }
table { font-variant-numeric: tabular-nums; }
caption { font-size: 0.9em; color: var(--ul-muted); padding-bottom: 0.45em; }

/* Figures, media, charts & diagrams */
img, svg { max-width: 100%; height: auto; }
figure { margin: 1.25em auto; break-inside: avoid; text-align: center; max-width: 100%; }
figure img { max-height: none; border-radius: var(--ul-radius); }
figcaption { white-space: pre-wrap; font-size: 0.88em; color: var(--ul-muted); line-height: 1.4; margin-top: 0.5em; }
.ul-chart, .ul-diagram { margin: 1.25em 0; }
.ul-chart-frame, .ul-diagram-frame { border: 1px solid var(--ul-rule); border-radius: calc(var(--ul-radius) + 2px); background: var(--ul-bg); padding: 1rem; overflow-x: auto; }
.ul-chart-frame svg, .ul-diagram-frame svg { display: block; margin: 0 auto; max-width: 100%; height: auto; }
.slate-video video, .slate-audio audio, .slate-media_embed iframe { width: 100%; max-width: 100%; }
video, audio, iframe { display: block; }
.slate-video video { border-radius: var(--ul-radius); background: #000; }
.slate-media_embed iframe { aspect-ratio: 16 / 9; border: 0; border-radius: var(--ul-radius); background: var(--ul-fill); }
.ul-embed-link { margin: 0.45em 0 0; font-size: 0.82em; color: var(--ul-muted); text-align: left; overflow-wrap: anywhere; }

/* Equations */
.ul-equation { display: block; margin: 1em 0; padding: 0.35em 0; text-align: center; overflow-x: auto; break-inside: avoid; }
.ul-equation-body { display: block; text-align: center; }
.ul-equation-caption { margin-top: 0.4em; font-size: 0.88em; color: var(--ul-muted); }
.ul-inline-equation { display: inline; }
math { font-family: "Latin Modern Math", "STIX Two Math", "Cambria Math", "Apple Symbols", math; font-size: 1.05em; }
math[display="block"] { display: block; margin: 0.25em auto; }

/* Table of contents (continuous web page: no dot leaders or page numbers) */
.ul-toc { margin: 1.25em 0 1.75em; padding: 1em 1.2em; background: var(--ul-fill); border: 1px solid var(--ul-rule); border-radius: calc(var(--ul-radius) + 2px); }
.ul-toc-title { font-size: 1.05em; margin: 0 0 0.6em; padding: 0; border: 0; }
.ul-toc-title::before { content: none; }
.ul-toc-level-2, .ul-toc-level-3, .ul-toc-level-4, .ul-toc-level-5, .ul-toc-level-6 { padding-left: 0; }
.ul-toc-entry a { align-items: baseline; padding: 0.18em 0.35em; border-radius: var(--ul-radius); transition: background-color 120ms ease; }
.ul-toc-entry a:hover { background: var(--ul-accent-soft); text-decoration: none; }
.ul-toc-leader::after { content: none; }
.ul-page { display: none; }
.ul-heading-number { font-variant-numeric: tabular-nums; }

/* Footnotes */
.ul-footnote-ref a { text-decoration: none; font-weight: 600; font-size: 0.85em; padding: 0 0.08em; }
.ul-footnote-def {
  display: flex;
  align-items: baseline;
  gap: 0.6em;
  margin-top: 0.55em;
  padding: 0.25em 0.4em;
  font-size: 0.88em;
  color: var(--ul-muted);
  border-radius: var(--ul-radius);
  transition: background-color 200ms ease;
}
.ul-footnote-def p, .ul-footnote-def .slate-p { margin: 0; }
.ul-footnote-def:target, .ul-footnote-ref a:target { background: var(--ul-accent-soft); color: var(--ul-ink); }
.ul-footnote-label { min-width: 1.4em; font-variant-numeric: tabular-nums; font-weight: 600; flex: none; }

/* Inline badges & files */
.ul-date {
  display: inline-block;
  background: var(--ul-fill);
  border: 1px solid var(--ul-rule);
  border-radius: calc(var(--ul-radius) + 1px);
  color: var(--ul-muted);
  font-size: 0.9em;
  padding: 0 0.4em;
  line-height: 1.45;
}
.ul-file {
  display: inline-flex;
  align-items: center;
  gap: 0.55em;
  padding: 0.55em 0.9em;
  margin: 0.35em 0;
  border: 1px solid var(--ul-rule);
  border-radius: calc(var(--ul-radius) + 1px);
  background: var(--ul-fill);
  color: var(--ul-ink);
  text-decoration: none;
  font-size: 0.92em;
  font-weight: 500;
}
.ul-file:hover { border-color: var(--ul-accent); text-decoration: none; }
.ul-file svg { width: 1.15em; height: 1.15em; flex: none; color: var(--ul-muted); }

/* Cover & front matter on screen */
.ul-cover {
  min-height: min(68vh, 580px);
  justify-content: center;
  padding: 2.5rem 0 2.75rem;
  margin-bottom: 2.5rem;
  border-bottom: 1px solid var(--ul-rule);
  ${coverBg ? `background: ${coverBg}; padding: clamp(2.5rem, 6vw, 4rem); border-radius: calc(var(--ul-radius) + 4px); border-bottom: 0;` : ""}
}
${coverBg ? `.ul-cover .ul-cover-title { color: inherit; }` : ""}
.ul-cover-logo { max-width: 220px; max-height: 110px; }
[data-entry-page="cover"] {
  min-height: min(68vh, 580px) !important;
  padding: 2.5rem 0 2.75rem;
  margin-bottom: 2.5rem;
  border-bottom: 1px solid var(--ul-rule);
}
[data-entry-page="cover"] > [data-cover-date] { margin-top: 2rem !important; padding-top: 0 !important; }
.ul-front { margin-bottom: 2.25rem; }

/* Page breaks: quiet on screen, real break when printed */
.slate-pagebreak { height: 0; margin: 1.5em 0; border-top: 1px dashed color-mix(in srgb, var(--ul-rule) 60%, transparent); }

/* Watermark */
.ul-watermark {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-repeat: no-repeat;
  background-position: center;
  background-size: contain;
  opacity: 0.9;
}

/* Print output: faithful physical page layout */
@media print {
  @page { size: ${widthMm}mm ${heightMm}mm; margin: ${marginMm}mm; }
  ${coverBg ? "@page cover { margin: 0; }" : ""}
  ${printMarginCss}
  html, body { background: var(--ul-bg); padding: 0; margin: 0; }
  .ul-document { max-width: none; margin: 0; }
  .ul-cover {
    min-height: ${coverBg ? `${heightMm - 1}mm` : `${heightMm - 2 * marginMm - 2}mm`};
    border-bottom: 0;
    border-radius: 0;
    margin-bottom: 0;
    ${coverBg ? `padding: ${marginMm}mm;` : "padding: 0;"}
    break-after: page;
  }
  [data-entry-page="cover"] {
    min-height: ${heightMm - 2 * marginMm - 2}mm !important;
    border-bottom: 0;
    padding: 0;
    margin-bottom: 0;
    break-after: page;
  }
  .ul-code-wrap pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
  .ul-table, .slate-table { overflow: visible; }
  figure img { max-height: ${heightMm - 2 * marginMm - 12}mm; object-fit: contain; }
  .slate-pagebreak { height: 0; margin: 0; border: 0; break-before: page; page-break-before: always; }
  .ul-toc { background: none; border: 0; padding: 0; }
  details, video, audio, iframe { display: none; }
}
  </style>
</head>
<body>${watermarkLayer}
<article class="ul-document">
${bodyContent}
</article>
</body>
</html>`
}
