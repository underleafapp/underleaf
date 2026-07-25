import { renderMarkdown, convertLatexToTypstMath } from "./markdown"
import { renderCover } from "./cover-styles"
import { renderSection, renderCode, renderTable, renderProblem, renderHr, renderCallout, renderBlockquote, renderDefinition, renderContact, renderExperience, renderEducation, renderProject } from "./block-variants"
import { escapeTypst, typstStr } from "./escape-typst"
import type { TypstRendererMap } from "./renderer"
import type { StyleDefaults } from "@/types/block"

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
  paperSize?: "a4" | "us-letter"
  styleDefaults?: StyleDefaults
  pinchToResize?: boolean
}

const defaultOptions: PdfOptions = {
  pageNumbers: true,
  pageNumberStart: 1,
  pageNumberOffset: 0,
  header: false,
  footer: true,
  syntaxHighlighting: true,
  lineNumbers: true,
  pinchToResize: false,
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
}

function alignContent(content: string, alignment?: string): string {
  if (!alignment || alignment === "center") return content
  return `#align(${alignment})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
}

function renderImage(data: any, opts?: PdfOptions): string {
  const { _imageId, _ext, caption, width, alignment, borderRadius } = data
  if (!_imageId) return ""
  const path = `/images/${_imageId}.${_ext || "png"}`
  const imgWidth = width || "100%"
  const img = borderRadius && borderRadius > 0
    ? `block(radius: ${borderRadius}pt, clip: true, image("${path}", width: ${imgWidth}))`
    : `image("${path}", width: ${imgWidth})`
  let result: string
  if (caption) {
    if (opts?.figureLabels !== false) {
      const prefix = opts?.figureLabelPrefix || "Figure"
      result = `#figure(\n  ${img},\n  caption: [${escapeTypst(caption)}],\n  supplement: [${escapeTypst(prefix)}],\n)`
    } else {
      result = `#figure(\n  ${img},\n  caption: [${escapeTypst(caption)}],\n  supplement: none,\n  numbering: none,\n)`
    }
  } else {
    result = `#${img}`
  }
  return alignContent(result, alignment)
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

function chartColor(c: string): string {
  if (c.startsWith("#")) return `rgb("${c}")`
  return c
}

function safeV(v: any): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function renderBarChart(data: any): string {
  const { labels, datasets, colors, title, barBorderRadius, showValues } = data
  const n = labels.length
  const ns = datasets.length
  const pal = colors?.length ? colors.map(chartColor) : chartDefaultColors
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

const renderers: TypstRendererMap = {
  cover: (data, opts) => renderCover(data, data.variant ?? opts?.styleDefaults?.cover),
  section: (data, opts) => {
    const variant = data.variant ?? opts?.styleDefaults?.section
    return renderSection({ ...data, content: renderMarkdown(data.content || "") }, variant)
  },
  code: (data, opts) => renderCode(data, data.variant ?? opts?.styleDefaults?.code, opts),
  image: (data, opts) => renderImage(data, opts),
  problem: (data, opts) => renderProblem(data, data.variant ?? opts?.styleDefaults?.problem),
  table: (data, opts) => renderTable(data, data.variant ?? opts?.styleDefaults?.table, opts),
  toc: (data) => renderToc(data),
  appendix: (data) => renderAppendix(data),
  hr: (data, opts) => renderHr(data.variant ?? opts?.styleDefaults?.hr),
  pagebreak: () => renderPageBreak(),
  math: (data, opts) => renderMath(data, opts),
  barchart: (data, opts) => renderBarChartBlock(data, opts),
  callout: (data, opts) => renderCallout({ ...data, variant: data.variant ?? opts?.styleDefaults?.callout }),
  blockquote: (data, opts) => renderBlockquote({ ...data, variant: data.variant ?? opts?.styleDefaults?.blockquote }),
  definition: (data, opts) => renderDefinition({ ...data, variant: data.variant ?? opts?.styleDefaults?.definition }),
  contact: (data) => renderContact(data),
  experience: (data) => renderExperience(data),
  education: (data) => renderEducation(data),
  project: (data) => renderProject(data),
}

function renderPageSetup(title: string, opts: PdfOptions): string {
  const { pageNumbers, pageNumberStart, pageNumberOffset, header, footer, paperSize, margin, accentColor } = opts
  const settings: string[] = []

  const paper = paperSize || "a4"
  let marginStr = "2.5cm"
  if (margin === "compact") marginStr = "1.5cm"
  else if (margin === "wide") marginStr = "3.5cm"

  settings.push(`#set page(`)
  settings.push(`  paper: "${paper}",`)
  settings.push(`  margin: (top: ${marginStr}, bottom: ${marginStr}, left: ${marginStr}, right: ${marginStr}),`)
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
  settings.push(`#set text(font: "Latin Modern Roman")`)
  settings.push(`#set heading(numbering: "1.1")`)

  if (accentColor && accentColor.trim() !== "" && accentColor !== "#000000") {
    settings.push(`#show heading: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#show link: set text(fill: rgb("${accentColor}"))`)
    settings.push(`#set table(stroke: 0.5pt + rgb("${accentColor}"))`)
    settings.push(`#set list(marker: text(fill: rgb("${accentColor}"))[•])`)
    settings.push(`#set enum(indent: 0pt, body-indent: 0.5em, numbering: n => text(fill: rgb("${accentColor}"))[#n.])`)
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

export function renderTemplate(
  title: string,
  blocks: any[],
  options?: Partial<PdfOptions>
): string {
  const opts = { ...defaultOptions, ...options }

  const parts: string[] = []
  parts.push(renderPageSetup(title, opts))
  parts.push("")
  parts.push(renderSyntaxHighlighting(opts.syntaxHighlighting))
  parts.push("")

  for (const block of blocks) {
    const render = (renderers as any)[block.type]
    if (!render) continue
    parts.push(render(block.data, opts))
  }

  return parts.join("\n\n")
}
