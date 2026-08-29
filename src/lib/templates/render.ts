import { renderMarkdown, convertLatexToTypstMath } from "./markdown"
import { renderCover } from "./cover-styles"
import { renderHeading, renderParagraph, renderSection, renderCode, renderTable, renderProblem, renderHr, renderCallout, renderBlockquote, renderDefinition, renderContact, renderExperience, renderEducation, renderProject, renderShape, renderList, renderFootnote, renderRef, renderBibliography } from "./block-variants"
import { escapeTypst, typstStr, normalizeColor, sanitizeLabel } from "./escape-typst"
import type { TypstRendererMap } from "./renderer"
import { TEXT_FONT_BLOCK_TYPES, type Block, type CoverPageConfig, type StyleDefaults, type VariableDefinition } from "@/types/block"
import { buildVariableContext, resolveBlockData, resolveVariables } from "./variables"
import { DEFAULT_FONT_FAMILY, resolveFontFamily } from "@/lib/fonts"

export interface SourceMapEntry {
  blockId: string
  startLine: number
  endLine: number
}

export type PaperSize = "a4" | "us-letter" | "legal" | "a3" | "a5" | "b5"
export type NumberingStyle = "1" | "1.1" | "1.1.1" | "I" | "I.1" | "a" | "a.1"

export interface PdfOptions {
  pageNumbers: boolean
  pageNumberStart: number
  pageNumberOffset: number
  header: boolean
  footer: boolean
  syntaxHighlighting: boolean
  lineNumbers: boolean
  figureLabels: boolean
  figureLabelPrefix: string
  tableLabels: boolean
  tableLabelPrefix: string

  mathLabels: boolean
  mathLabelPrefix: string
  enforceMandatory: boolean
  showSourceTab: boolean
  showAgentTab: boolean
  accentColor?: string
  margin?: "compact" | "normal" | "wide"
  paperSize?: PaperSize
  styleDefaults?: StyleDefaults
  pinchToResize?: boolean

  fontFamily?: string
  fontSize?: number
  lineSpacing?: number
  justify?: boolean
  customMargins?: { top?: string; bottom?: string; left?: string; right?: string }
  headingNumbering?: NumberingStyle
  figureNumbering?: NumberingStyle
  tableNumbering?: NumberingStyle
  mathNumbering?: NumberingStyle
  pdfBookmarks?: boolean
  pdfTitle?: string
  pdfAuthor?: string
  pdfKeywords?: string
  imageCompression?: { enabled: boolean; level?: number }
  /** Document-level cover page (export-dialog toggle). Absent/disabled → none emitted. */
  coverPage?: CoverPageConfig
}

const defaultOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  pageNumberOffset: 0,
  header: false,
  footer: true,
  syntaxHighlighting: true,
  lineNumbers: false,
  pinchToResize: true,
  figureLabels: true,
  figureLabelPrefix: "Figure",
  tableLabels: true,
  tableLabelPrefix: "Table",

  mathLabels: true,
  mathLabelPrefix: "Equation",
  enforceMandatory: false,
  showSourceTab: false,
  showAgentTab: true,
  accentColor: "",
  margin: "normal",
  paperSize: "a4",

  fontFamily: "",
  fontSize: 0,
  lineSpacing: 0,
  justify: false,
  figureNumbering: "1.1",
  tableNumbering: "1.1",
  mathNumbering: "1.1",
  pdfBookmarks: true,
  pdfTitle: "",
  pdfAuthor: "",
  pdfKeywords: "",
  imageCompression: { enabled: false, level: 70 },
}

function alignContent(content: string, alignment?: string): string {
  if (!alignment) return content
  return `#align(${alignment})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}

/**
 * Wrap a block's rendered output in a scoped font override. Typst set rules
 * apply only to subsequent content in the same scope, so the `#set text`
 * emitted first inside the `#block` wrapper applies to the whole block and
 * never leaks into the next block. Unset/unresolvable values return the
 * output untouched (byte-identical to today).
 */
export function applyBlockFont(output: string, fontFamily?: string): string {
  const family = resolveFontFamily(fontFamily)
  if (!family) return output
  return `#block[\n  #set text(font: "${escapeTypst(family)}")\n  ${output.replace(/\n/g, "\n  ")}\n]`
}

const PAPER_SIZES: Record<string, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  "us-letter": { width: 215.9, height: 279.4 },
  legal: { width: 215.9, height: 355.6 },
  a3: { width: 297, height: 420 },
  a5: { width: 148, height: 210 },
  b5: { width: 176, height: 250 },
}

const MARGIN_VALUES: Record<string, number> = {
  compact: 15,
  normal: 25,
  wide: 35,
}

function parseCm(v?: string, fallback: number = 25): number {
  if (!v) return fallback
  const normalized = v.replace(",", ".").replace(/cm$/i, "").trim()
  const num = parseFloat(normalized)
  if (!Number.isFinite(num) || num < 0) return fallback
  return num * 10
}

export function getContentArea(opts?: Partial<PdfOptions>): { width: number; height: number } {
  const paper = PAPER_SIZES[opts?.paperSize || "a4"] ?? PAPER_SIZES.a4
  const marginVal = MARGIN_VALUES[opts?.margin || "normal"] ?? MARGIN_VALUES.normal

  if (opts?.customMargins) {
    return {
      width: Math.max(0, paper.width - parseCm(opts.customMargins.left, marginVal) - parseCm(opts.customMargins.right, marginVal)),
      height: Math.max(0, paper.height - parseCm(opts.customMargins.top, marginVal) - parseCm(opts.customMargins.bottom, marginVal)),
    }
  }

  return {
    width: paper.width - 2 * marginVal,
    height: paper.height - 2 * marginVal,
  }
}

function wrapFigure(img: string, data: any, opts?: PdfOptions): string {
  const { caption, alignment } = data
  const label = sanitizeLabel(data.label || "")
  let inner: string
  if (caption) {
    if (opts?.figureLabels !== false) {
      const prefix = opts?.figureLabelPrefix || "Figure"
      inner = `#figure(\n  ${img},\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    } else {
      inner = `#figure(\n  ${img},\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
    }
  } else if (label) {
    if (opts?.figureLabels !== false) {
      inner = `#figure(\n  ${img},\n  caption: none,\n)`
    } else {
      inner = `#figure(\n  ${img},\n  caption: none,\n  numbering: none,\n)`
    }
  } else {
    inner = `#${img}`
  }
  if (label) inner += ` <${label}>`
  return alignContent(inner, alignment)
}

// Clamp a percentage image width so a tall image never overflows the content
// area; pt/other widths are passed through untouched.
function fitPercentWidth(imgWidth: string, naturalWidth: unknown, naturalHeight: unknown, opts?: PdfOptions): string {
  if (typeof naturalWidth !== "number" || typeof naturalHeight !== "number" || naturalWidth <= 0 || naturalHeight <= 0) {
    return imgWidth
  }
  const pctStr = String(imgWidth).replace("%", "").trim()
  const isPercent = String(imgWidth).includes("%")
  const pct = parseFloat(pctStr)
  if (!Number.isFinite(pct) || pct <= 0 || !isPercent) return imgWidth
  const content = getContentArea(opts)
  const renderedH = content.width * (pct / 100) * (naturalHeight / naturalWidth)
  if (renderedH > content.height) {
    const maxPct = (content.height / content.width) * (naturalWidth / naturalHeight) * 100
    return `${Math.min(pct, maxPct).toFixed(1)}%`
  }
  return imgWidth
}

function renderImage(data: any, opts?: PdfOptions): string {
  const { _imageId, _ext, width, borderRadius, borderColor, borderWidth, naturalWidth, naturalHeight } = data
  if (!_imageId) return ""
  const path = `/images/${_imageId}.${_ext || "png"}`
  const imgWidth = fitPercentWidth(width || "100%", naturalWidth, naturalHeight, opts)

  const border = normalizeColor(borderColor)
  const hasBorder = border && borderWidth && borderWidth > 0
  const borderAttr = hasBorder ? `stroke: ${borderWidth}pt + rgb("${border}"),` : ""
  let img: string
  if (borderRadius && borderRadius > 0) {
    img = `block(radius: ${borderRadius}pt, clip: true, ${borderAttr} image("${path}", width: ${imgWidth}))`
  } else if (hasBorder) {
    img = `block(${borderAttr} inset: 0pt, image("${path}", width: ${imgWidth}))`
  } else {
    img = `image("${path}", width: ${imgWidth})`
  }
  return wrapFigure(img, data, opts)
}

function renderMermaidBlock(data: any, opts?: PdfOptions): string {
  const { _imageId, _ext, width, naturalWidth, naturalHeight, source } = data
  if (!_imageId) {
    const src = typeof source === "string" ? source.trim() : ""
    if (!src) return ""
    const lines = src.split("\n").map((line) => `// ${line}`).join("\n")
    return `/* Mermaid diagram source (not rendered in this view): */\n${lines}`
  }
  const path = `/images/${_imageId}.${_ext || "svg"}`
  const imgWidth = fitPercentWidth(width || "100%", naturalWidth, naturalHeight, opts)
  return wrapFigure(`image("${path}", width: ${imgWidth})`, data, opts)
}

function renderDrawingBlock(data: any, opts?: PdfOptions): string {
  const { _imageId, _ext, width, naturalWidth, naturalHeight, strokes } = data
  if (!_imageId) {
    const count = Array.isArray(strokes) ? strokes.length : 0
    return count > 0
      ? `/* Drawing block (${count} strokes, not rendered in this view): */`
      : ""
  }
  const path = `/images/${_imageId}.${_ext || "svg"}`
  const imgWidth = fitPercentWidth(width || "100%", naturalWidth, naturalHeight, opts)
  return wrapFigure(`image("${path}", width: ${imgWidth})`, data, opts)
}

function renderToc(data: any): string {
  const { title } = data
  return `#outline(title: [${escapeTypst(title || "Table of Contents")}])`
}

function renderAppendix(data: any): string {
  const { title, content } = data
  return `= Appendix: ${escapeTypst(title || "Appendix")}\n\n${renderMarkdown(content || "")}`
}

function renderPageBreak(): string {
  return `#pagebreak()`
}

function renderMath(data: any, opts?: PdfOptions): string {
  const { equation, isBlock, caption } = data
  const eq = equation || ""
  if (!eq.trim()) return ""
  const convertedEq = convertLatexToTypstMath(eq)
  let result = isBlock ? `\n$ ${convertedEq} $\n` : `$${convertedEq}$`
  if (caption && isBlock) {
    if (opts?.mathLabels !== false) {
      const prefix = opts?.mathLabelPrefix || "Equation"
      result = `#figure(\n  $ ${convertedEq} $,\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    } else {
      result = `#figure(\n  $ ${convertedEq} $,\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
    }
  } else if (isBlock && sanitizeLabel(data.label || "")) {
    if (opts?.mathLabels !== false) {
      const prefix = opts?.mathLabelPrefix || "Equation"
      result = `#figure(\n  $ ${convertedEq} $,\n  caption: none,\n  supplement: [${escapeTypst(prefix)}],\n)`
    } else {
      result = `#figure(\n  $ ${convertedEq} $,\n  caption: none,\n  supplement: none,\n  numbering: none,\n)`
    }
  }
  return result
}

const chartDefaultColors = [
  `rgb("#3B82F6")`,
  `rgb("#EF4444")`,
  `rgb("#22C55E")`,
  `rgb("#EAB308")`,
  `rgb("#A855F7")`,
  `rgb("#F97316")`,
  `rgb("#EC4899")`,
  `rgb("#14B8A6")`,
]

function chartColor(c: string): string | undefined {
  if (!c.startsWith("#")) return c
  const n = normalizeColor(c)
  return n ? `rgb("${n}")` : undefined
}

function safeV(v: any): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function renderBarChart(data: any): string {
  const { labels, datasets, colors, title, barBorderRadius, showValues } = data
  const n = labels.length
  const ns = datasets.length
  const pal = colors?.length ? colors.filter(Boolean).map(chartColor).filter((c: string | undefined): c is string => !!c) : chartDefaultColors
  const allVals = datasets.flatMap((d: any) => d.data.map(safeV))
  const maxVal = Math.max(...allVals, 1)
  const plotW = 9
  const plotH = 4.5
  const gw = plotW / n
  const bw = gw * 0.7 / ns
  const radius = typeof barBorderRadius === "number" ? barBorderRadius : 1

  const lines: string[] = []
  lines.push(`stack(dir: ttb, spacing: 0pt)[`)
  if (title) {
    lines.push(`  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))${typstStr(title)}`)
    lines.push(`  #v(0.2cm)`)
  }
  lines.push(`  #block(width: 100%, height: ${(plotH + 1.5).toFixed(1)}cm, inset: 0pt, stroke: none)[`)

  // Y-axis
  lines.push(`    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, ${plotH}cm))]`)
  // X-axis
  lines.push(`    #place(top + left, dx: 2.5cm, dy: ${(0.5 + plotH).toFixed(1)}cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (${plotW}cm, 0pt))]`)

  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const y = 0.5 + i * (plotH / 4)
    const val = maxVal * (4 - i) / 4
    lines.push(`    #place(top + left, dx: 2.5cm, dy: ${y.toFixed(2)}cm)[#line(stroke: 0.3pt + luma(220), end: (${plotW}cm, 0pt))]`)
    lines.push(`    #place(top + left, dx: 2.2cm, dy: ${(y - 0.12).toFixed(2)}cm)[#text(size: 7pt, fill: luma(140))[${Math.round(val)}]]`)
  }

  // Bars
  for (let i = 0; i < n; i++) {
    const gx = 2.5 + i * gw
    for (let j = 0; j < ns; j++) {
      const v = safeV(datasets[j].data[i])
      const bh = Math.max(v / maxVal * plotH, 0.05)
      const bx = gx + gw * 0.15 + j * bw
      lines.push(`    #place(top + left, dx: ${bx.toFixed(2)}cm, dy: ${(0.5 + plotH - bh).toFixed(2)}cm)[`)
      lines.push(`      #rect(fill: ${pal[j % pal.length]}, width: ${(bw * 0.85).toFixed(2)}cm, height: ${bh.toFixed(2)}cm, stroke: none, radius: ${radius}pt)`)
      lines.push(`    ]`)
      if (showValues && bh > 0.3) {
        const vy = 0.5 + plotH - bh - 0.2
        lines.push(`    #place(top + left, dx: ${(bx + bw * 0.425 - 0.3).toFixed(2)}cm, dy: ${vy.toFixed(2)}cm)[#text(size: 6pt, fill: luma(100))[${Math.round(v)}]]`)
      }
    }
    // Label
    const lx = 2.5 + i * gw + gw * 0.5
    lines.push(`    #place(top + left, dx: ${(lx - 0.5).toFixed(2)}cm, dy: ${(0.5 + plotH + 0.3).toFixed(2)}cm)[`)
    lines.push(`      #text(size: 7pt, fill: luma(120))${typstStr(labels[i])}`)
    lines.push(`    ]`)
  }

  // Legend
  if (ns > 1) {
    for (let j = 0; j < ns; j++) {
      const lx = 2.5 + j * 4
      lines.push(`    #place(top + left, dx: ${lx.toFixed(1)}cm, dy: 0.1cm)[#rect(fill: ${pal[j % pal.length]}, width: 0.3cm, height: 0.3cm, stroke: none, radius: 0.5pt) #text(size: 7pt, fill: luma(120))${typstStr(datasets[j].label)}]`)
    }
  }

  lines.push(`  ]`)
  lines.push(`]`)
  return lines.join("\n")
}

function renderBarChartBlock(data: any, opts?: PdfOptions): string {
  const { caption, alignment } = data
  if (!data.labels?.length || !data.datasets?.length) return ""

  let result: string
  if (caption) {
    if (opts?.figureLabels !== false) {
      const prefix = opts?.figureLabelPrefix || "Figure"
      result = `#figure(\n  ${renderBarChart(data).replace(/\n/g, "\n  ")},\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    } else {
      result = `#figure(\n  ${renderBarChart(data).replace(/\n/g, "\n  ")},\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
    }
  } else {
    result = `#figure(\n  ${renderBarChart(data).replace(/\n/g, "\n  ")},\n  caption: none,\n  numbering: none,\n)`
  }
  return alignContent(result, alignment)
}

function wrapLabel(output: string, label?: string): string {
  const clean = sanitizeLabel(label || "")
  if (!clean) return output
  if (!output.trim() || output.trim().startsWith("/*")) return output
  return `${output}\n<${clean}>`
}

const renderers: TypstRendererMap = {
  heading: (data, opts) => renderHeading(data, opts),
  paragraph: (data) => renderParagraph(data),
  section: (data, opts) => {
    const variant = data.variant ?? opts?.styleDefaults?.section
    return renderSection({ ...data, content: renderMarkdown(data.content || "") }, variant, opts)
  },
  code: (data, opts) => wrapLabel(renderCode(data, data.variant ?? opts?.styleDefaults?.code, opts), data.label),
  image: (data, opts) => renderImage(data, opts),
  problem: (data, opts) => renderProblem(data, data.variant ?? opts?.styleDefaults?.problem),
  table: (data, opts) => wrapLabel(renderTable(data, data.variant ?? opts?.styleDefaults?.table, opts), data.label),
  toc: (data) => renderToc(data),
  appendix: (data) => renderAppendix(data),
  hr: (data, opts) => renderHr(data.variant ?? opts?.styleDefaults?.hr),
  pagebreak: () => renderPageBreak(),
  math: (data, opts) => wrapLabel(renderMath(data, opts), data.label),
  barchart: (data, opts) => renderBarChartBlock(data, opts),
  mermaid: (data, opts) => renderMermaidBlock(data, opts),
  drawing: (data, opts) => renderDrawingBlock(data, opts),
  callout: (data, opts) => renderCallout({ ...data, variant: data.variant ?? opts?.styleDefaults?.callout }),
  blockquote: (data, opts) => renderBlockquote({ ...data, variant: data.variant ?? opts?.styleDefaults?.blockquote }),
  definition: (data, opts) => renderDefinition({ ...data, variant: data.variant ?? opts?.styleDefaults?.definition }),
  contact: (data) => renderContact(data),
  experience: (data) => renderExperience(data),
  education: (data) => renderEducation(data),
  project: (data) => renderProject(data),
  shape: (data) => renderShape(data),
  list: (data) => renderList(data),
  footnote: (data) => renderFootnote(data),
  ref: (data) => renderRef(data),
  bibliography: (data) => renderBibliography(data),
}

function pageMarginStr(opts: PdfOptions): string {
  const { margin, customMargins } = opts
  if (customMargins) {
    const t = Math.max(0, parseCm(customMargins.top, 25) / 10).toFixed(1) + "cm"
    const b = Math.max(0, parseCm(customMargins.bottom, 25) / 10).toFixed(1) + "cm"
    const l = Math.max(0, parseCm(customMargins.left, 25) / 10).toFixed(1) + "cm"
    const r = Math.max(0, parseCm(customMargins.right, 25) / 10).toFixed(1) + "cm"
    return `(top: ${t}, bottom: ${b}, left: ${l}, right: ${r})`
  }
  let m = "2.5cm"
  if (margin === "compact") m = "1.5cm"
  else if (margin === "wide") m = "3.5cm"
  return `(top: ${m}, bottom: ${m}, left: ${m}, right: ${m})`
}

function paperSizeValue(size?: string): string {
  const valid: Record<string, string> = {
    a4: '"a4"', "us-letter": '"us-letter"', legal: '"legal"',
    a3: '"a3"', a5: '"a5"', b5: '"b5"',
  }
  return valid[size || "a4"] || '"a4"'
}

function numberingStyle(s?: string): string {
  const valid: Record<string, string> = {
    "1": '"1"', "1.1": '"1.1"', "1.1.1": '"1.1.1"',
    I: '"I"', "I.1": '"I.1"', a: '"a"', "a.1": '"a.1"',
  }
  return s ? (valid[s] || "none") : "none"
}

function renderPageSetup(title: string, opts: PdfOptions): string {
  const { pageNumbers, pageNumberStart, pageNumberOffset, header, footer, accentColor,
    fontFamily, fontSize, lineSpacing, headingNumbering } = opts
  const settings: string[] = []

  settings.push(`#set page(`)
  settings.push(`  paper: ${paperSizeValue(opts.paperSize)},`)
  settings.push(`  margin: ${pageMarginStr(opts)},`)
  if (header) {
    settings.push(`  header: align(left)[${escapeTypst(title)}],`)
  } else {
    settings.push(`  header: none,`)
  }
  if (pageNumbers && footer !== false) {
    settings.push(`  footer: context {`)
    settings.push(`    let p = counter(page).get().first()`)
    settings.push(`    if p >= ${pageNumberStart} {`)
    settings.push(`      align(center)[#(p - ${pageNumberStart} + 1 + ${pageNumberOffset})]`)
    settings.push(`    }`)
    settings.push(`  },`)
    settings.push(`  numbering: "1",`)
  } else {
    settings.push(`  footer: none,`)
    settings.push(`  numbering: none,`)
  }
  settings.push(`)`)

  const font = resolveFontFamily(fontFamily) ?? DEFAULT_FONT_FAMILY
  const textSettings: string[] = [`font: "${escapeTypst(font)}"`]
  if (fontSize && fontSize > 0) textSettings.push(`size: ${fontSize}pt`)
  settings.push(`#set text(${textSettings.join(", ")})`)
  settings.push(`#show math.equation: set text(font: ("New Computer Modern Math", "Latin Modern Math"))`)

  if (lineSpacing && lineSpacing > 0) {
    settings.push(`#set leading(${lineSpacing}em)`)
  }

  settings.push(`#set heading(numbering: ${numberingStyle(headingNumbering)})`)

  const accent = normalizeColor(accentColor)

  if (accent && accent !== "#000000") {
    settings.push(`#show heading: set text(fill: rgb("${accent}"))`)
    settings.push(`#show link: set text(fill: rgb("${accent}"))`)
    settings.push(`#set table(stroke: 0.5pt + rgb("${accent}"))`)
  } else {
    settings.push(`#show link: set text(fill: rgb("#1d4ed8"))`)
  }

  return settings.join("\n")
}

function renderSyntaxHighlighting(_enabled: boolean): string {
  return `#show raw.where(block: true): it => {
  set block(fill: luma(242), inset: 8pt, stroke: 0.5pt + luma(204), radius: 4pt)
  set text(size: 9pt)
  it
}`
}

/** Source-map id for the document-level cover page region. */
export const COVER_SOURCE_ID = "__cover__"

/**
 * Resolve template variables inside the cover config and render it to
 * Typst, including the scoped per-cover font override. Returns null when
 * no cover page is enabled.
 */
function renderCoverOutput(coverPage: CoverPageConfig | null | undefined, context: ReturnType<typeof buildVariableContext>): string | null {
  if (!coverPage) return null
  const resolved = resolveBlockData(coverPage as unknown as Record<string, unknown>, context) as unknown as CoverPageConfig
  return applyBlockFont(renderCover(resolved, resolved.variant), resolved.fontFamily)
}

export function renderTemplate(
  title: string,
  blocks: any[],
  options?: Partial<PdfOptions>,
  variables?: VariableDefinition[]
): { source: string; sourceMap: SourceMapEntry[] } {
  const opts = { ...defaultOptions, ...options }
  // Variables resolve from the cover config even when the cover page is
  // disabled — toggling the page off must not silently break {{title}} etc.
  const activeCover = opts.coverPage?.enabled ? opts.coverPage : null

  const context = buildVariableContext(opts.coverPage ?? null, variables || [])
  const resolvedTitle = resolveVariables(title, context)
  const resolvedBlocks = blocks.map((b) => ({
    ...b,
    data: resolveBlockData(b.data, context),
  }))
  const unnumberedSectionLabels = !opts.headingNumbering
    ? new Set(resolvedBlocks
      .filter((block) => block.type === "section" && typeof block.data?.label === "string")
      .map((block) => sanitizeLabel(block.data.label)))
    : new Set<string>()

  const parts: string[] = []
  parts.push(renderPageSetup(resolvedTitle, opts))
  parts.push("")
  parts.push(renderSyntaxHighlighting(opts.syntaxHighlighting))
  parts.push("")

  const blockOutputs: Array<{ blockId: string; output: string }> = []

  const coverOut = renderCoverOutput(activeCover, context)
  if (coverOut) {
    blockOutputs.push({ blockId: COVER_SOURCE_ID, output: coverOut })
    parts.push(coverOut)
  }

  for (const block of resolvedBlocks) {
    if (block.type === "ref" && unnumberedSectionLabels.has(sanitizeLabel(String(block.data?.target || "")))) {
      continue
    }
    const render = (renderers as any)[block.type]
    if (!render) continue
    let out = render(block.data, opts)
    if (TEXT_FONT_BLOCK_TYPES.includes(block.type)) {
      out = applyBlockFont(out, block.data?.fontFamily)
    }
    blockOutputs.push({ blockId: block.id, output: out })
    parts.push(out)
  }

  const source = parts.join("\n\n")

  const sourceMap: SourceMapEntry[] = []
  const headerLen = parts.slice(0, 4).join("\n\n").length
  let cursor = headerLen

  for (const { blockId, output } of blockOutputs) {
    if (!output) continue
    const idx = source.indexOf(output, cursor)
    if (idx === -1) continue
    const startLine = source.slice(0, idx).split("\n").length
    const endLine = startLine + output.split("\n").length - 1
    sourceMap.push({ blockId, startLine, endLine })
    cursor = idx + output.length
  }

  return { source, sourceMap }
}

/**
 * Render a single block's Typst output, including its scoped per-block
 * font override. Used by block-level exports (PNG/SVG) which build their
 * own page setup around the block.
 */
export function renderSingleBlockOutput(block: Block, options?: Partial<PdfOptions>): string {
  const opts = { ...defaultOptions, ...options }
  const render = (renderers as any)[block.type]
  if (!render) return ""
  let out = render(block.data, opts)
  if (TEXT_FONT_BLOCK_TYPES.includes(block.type)) {
    out = applyBlockFont(out, (block.data as { fontFamily?: string }).fontFamily)
  }
  return out
}

/**
 * Typst source for a cover-page-only document, using the same page setup
 * as a full compile so the export dialog's live preview is pixel-faithful.
 * Returns null when no cover page is enabled.
 */
export function buildCoverPreviewSource(options?: Partial<PdfOptions>): string | null {
  const opts = { ...defaultOptions, ...options }
  const activeCover = opts.coverPage?.enabled ? opts.coverPage : null
  if (!activeCover) return null

  const context = buildVariableContext(activeCover, [])
  const out = renderCoverOutput(activeCover, context)
  if (!out) return null

  return [renderPageSetup("", opts), "", out].join("\n\n")
}
