import type { TElement } from "platejs"
import { escapeTypst, escapeTypstString, normalizeColor, normalizeTypstUrl, sanitizeTypstText, typstStr } from "@/lib/templates/escape-typst"
import { applyBlockFont } from "./settings"
import { convertLatexMathSafely, serializeInline } from "./serialize-text"
import { CALLOUT_VARIANTS, isTypstContractType, normalizeCalloutVariant, TYPST_INLINE_TYPES } from "./contract"
import type { TypstRenderContext, TypstRenderer } from "./types"

const UNORDERED_LIST_STYLES = new Set([
  "disc",
  "bullet",
  "circle",
  "square",
  "disclosure-open",
  "disclosure-closed",
  "none",
])

const ORDERED_LIST_STYLES = new Set([
  "decimal",
  "number",
  "lower-alpha",
  "upper-alpha",
  "lower-roman",
  "upper-roman",
  "lower-greek",
  "decimal-leading-zero",
])

const KNOWN_PASSTHROUGH_TYPES = new Set([
  "code_line",
  "code_syntax",
  "tr",
  "table_row",
  "td",
  "th",
  "table_cell",
  "table_header_cell",
  "li",
  "lic",
])

const INLINE_NODE_TYPES = new Set<string>(TYPST_INLINE_TYPES)

function addDiagnostic(ctx: TypstRenderContext, message: string, severity: "warning" | "info" = "warning"): void {
  ctx.diagnostics.push({ severity, message })
}

function nodeLabel(node: TElement): string {
  return typeof node.type === "string" && node.type ? node.type : "block"
}

function visibleFallback(node: TElement, ctx: TypstRenderContext, detail?: string): string {
  const label = detail || `Unsupported ${nodeLabel(node)} block`
  addDiagnostic(ctx, `${label} was rendered as a visible fallback.`)
  const content = serializeBlockChildren(node, ctx)
  const caption = captionText((node as Record<string, unknown>).caption, ctx)
  return `#block(
  fill: luma(245),
  stroke: 0.5pt + luma(190),
  inset: 7pt,
  radius: 3pt,
)[
  #text(fill: luma(105), size: 8pt)[${escapeTypst(label)}]
  ${content ? `\n  ${content.replace(/\n/g, "\n  ")}` : ""}
  ${caption ? `\n  #text(size: 8pt, fill: luma(110))[${caption}]` : ""}
]`
}

/** Serialize block descendants while preserving their Plate structure. */
export function serializeBlockChildren(node: TElement, ctx: TypstRenderContext): string {
  if (!Array.isArray(node.children)) return ""
  return serializeBlockSequence(node.children.filter((child) => child !== null && child !== undefined && typeof child === "object") as TElement[], ctx)
}

export function serializeBlockSequence(children: TElement[], ctx: TypstRenderContext): string {
  const outputs: string[] = []

  for (let index = 0; index < children.length;) {
    const child = children[index]
    if (typeof (child as Record<string, unknown>).text === "string") {
      outputs.push(serializeInline([child], ctx))
      index += 1
      continue
    }

    const type = typeof child.type === "string" ? child.type : ""
    if (isListNode(child)) {
      const cluster = renderListCluster(children.slice(index), ctx)
      outputs.push(cluster.output)
      index += cluster.count
      continue
    }

    if (KNOWN_PASSTHROUGH_TYPES.has(type)) {
      outputs.push(serializeBlockChildren(child, ctx))
    } else {
      outputs.push(renderNode(child, ctx))
    }
    index += 1
  }

  return outputs.filter((output) => output.trim()).join("\n\n")
}

function safeTextSize(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 200) return `${value}pt`
  if (typeof value !== "string") return undefined
  const size = value.trim()
  const match = size.match(/^(\d+(?:\.\d+)?)(pt|px|em|mm|cm|in|%)$/)
  if (!match) return undefined
  if (match[2] === "px") return `${(Number(match[1]) * 0.75).toFixed(2).replace(/\.00$/, "")}pt`
  return size
}

function hasConfiguredValue(value: unknown): boolean {
  return value !== undefined && value !== null && (typeof value !== "string" || value.trim().length > 0)
}

function safePositiveNumber(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

function safeWidth(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return `${Math.min(value, 1200)}pt`
  }
  if (typeof value !== "string") return "100%"
  const width = value.trim()
  const numeric = Number(width)
  if (Number.isFinite(numeric) && numeric > 0) return `${Math.min(numeric, 1200)}pt`
  const match = width.match(/^(\d+(?:\.\d+)?)(%|pt|px|cm|mm|in|em)$/)
  if (!match) return "100%"
  return match[2] === "px"
    ? `${(Number(match[1]) * 0.75).toFixed(2).replace(/\.00$/, "")}pt`
    : width
}

function safeMediaPath(path: string): string {
  return escapeTypstString(path)
}

function captionText(value: unknown, ctx: TypstRenderContext): string {
  if (typeof value === "string") return escapeTypst(value.trim())
  if (Array.isArray(value)) {
    const hasBlockDescendant = value.some((item) => {
      if (!item || typeof item !== "object" || "text" in (item as Record<string, unknown>)) return false
      const type = (item as Record<string, unknown>).type
      return typeof type === "string" && !INLINE_NODE_TYPES.has(type)
    })
    return (hasBlockDescendant
      ? serializeBlockSequence(value.filter((item) => item && typeof item === "object") as TElement[], ctx)
      : serializeInline(value, ctx)).trim()
  }
  if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).children)) {
    return captionText((value as Record<string, unknown>).children, ctx)
  }
  return ""
}

function alignContent(content: string, align?: unknown): string {
  if (typeof align !== "string" || !align || align === "left" || align === "start") return content
  if (align === "justify") {
    return `#block[\n  #set par(justify: true)\n  ${content.replace(/\n/g, "\n  ")}\n]`
  }
  if (align === "center" || align === "right" || align === "end") {
    const target = align === "end" ? "right" : align
    return `#align(${target})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
  }
  return content
}

function applyBlockStyles(output: string, node: TElement, ctx: TypstRenderContext): string {
  if (!output.trim()) return output
  const record = node as Record<string, unknown>
  const color = normalizeColor(typeof record.color === "string" ? record.color : undefined)
  const backgroundColor = normalizeColor(typeof record.backgroundColor === "string" ? record.backgroundColor : undefined)
  const fontSize = safeTextSize(record.fontSize)
  const lineHeight = typeof record.lineHeight === "number" && Number.isFinite(record.lineHeight) && record.lineHeight > 0
    ? record.lineHeight
    : undefined

  if (typeof record.color === "string" && !color) addDiagnostic(ctx, `Invalid color on ${nodeLabel(node)} was ignored.`)
  if (typeof record.backgroundColor === "string" && !backgroundColor && node.type !== "callout") {
    addDiagnostic(ctx, `Invalid background color on ${nodeLabel(node)} was ignored.`)
  }
  if (hasConfiguredValue(record.fontSize) && !fontSize) addDiagnostic(ctx, `Invalid font size on ${nodeLabel(node)} was ignored.`)
  if (color) output = `#text(fill: rgb("${color}"))[${output}]`
  if (backgroundColor && node.type !== "callout") output = `#block(fill: rgb("${backgroundColor}"), inset: 2pt)[${output}]`
  if (fontSize) output = `#text(size: ${fontSize})[${output}]`
  if (lineHeight) output = `#block[\n  #set par(leading: ${lineHeight}em)\n  ${output.replace(/\n/g, "\n  ")}\n]`
  const indent = typeof record.indent === "number" && Number.isFinite(record.indent) && record.indent > 0 && !isListNode(node)
    ? Math.min(record.indent, 20) * 1.5
    : undefined
  if (indent) output = `#pad(left: ${indent}em)[${output}]`
  return alignContent(output, record.align)
}

function renderParagraph(node: TElement, ctx: TypstRenderContext): string {
  const inline = serializeInline(node.children as unknown[], ctx)
  if (isListNode(node)) return renderListRun([node], ctx)
  return inline
}

function renderHeading(node: TElement, ctx: TypstRenderContext): string {
  const inline = serializeInline(node.children as unknown[], ctx)
  const level = node.type === "h1" ? 1
    : node.type === "h2" ? 2
    : node.type === "h3" ? 3
    : node.type === "h4" ? 4
    : node.type === "h5" ? 5
    : 6
  return `${"=".repeat(level)} ${inline}`
}

function renderBlockquote(node: TElement, ctx: TypstRenderContext): string {
  const inner = serializeBlockChildren(node, ctx) || `#text(fill: luma(115))[Empty quote]`
  return `#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[\n  ${inner.replace(/\n/g, "\n  ")}\n]`
}

function renderHr(node: TElement, ctx: TypstRenderContext): string {
  const variant = typeof node.variant === "string" ? node.variant : typeof node.style === "string" ? node.style : "line"
  if (variant === "spacer" || variant === "space" || variant === "invisible") return `#v(1em)`
  if (!["line", "dashed", "dotted", "thick"].includes(variant)) {
    if (variant !== "") addDiagnostic(ctx, `Unknown divider style ${variant}; using line.`)
    return `#line(length: 100%, stroke: 0.5pt + luma(180))`
  }
  const thickness = variant === "thick" ? "1.5pt" : "0.5pt"
  const dash = variant === "dashed" ? `, dash: "dashed"` : variant === "dotted" ? `, dash: "dotted"` : ""
  return `#line(length: 100%, stroke: (paint: luma(180), thickness: ${thickness}${dash}))`
}

function renderCodeBlock(node: TElement, ctx: TypstRenderContext): string {
  const lang = typeof node.lang === "string" ? node.lang.replace(/[^A-Za-z0-9_+#.-]/g, "") : ""
  const lines: string[] = []
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const c = child as Record<string, unknown>
      if ((c.type === "code_line" || c.type === "code_syntax") && Array.isArray(c.children)) {
        lines.push(c.children.map((leaf: any) => typeof leaf.text === "string" ? leaf.text : "").join(""))
      } else if (typeof c.text === "string") {
        lines.push(c.text)
      }
    }
  }
  const rawCode = sanitizeTypstText(lines.join("\n"))
  let longestRun = 0
  for (const match of rawCode.matchAll(/`+/g)) longestRun = Math.max(longestRun, match[0].length)
  const fence = "`".repeat(Math.max(3, longestRun + 1))
  if (!rawCode && !Array.isArray(node.children)) addDiagnostic(ctx, "Code block has no readable content.")
  return `${fence}${lang}\n${rawCode}\n${fence}`
}

function tableCellContent(cell: TElement, ctx: TypstRenderContext): string {
  return serializeBlockChildren(cell, ctx) || serializeInline(cell.children as unknown[], ctx)
}

function tableColumns(node: TElement, count: number): string {
  const sizes = Array.isArray(node.colSizes) ? node.colSizes : []
  const columns = Array.from({ length: count }, (_, index) => {
    const value = sizes[index]
    const size = typeof value === "number" ? value : Number(value)
    if (Number.isFinite(size) && size > 0) return `${Math.min(size, 2000)}pt`
    if (typeof value === "string" && /^(?:\d+(?:\.\d+)?)(?:%|pt|cm|mm|in|em|fr)$/.test(value.trim())) return value.trim()
    return "1fr"
  })
  return columns.join(", ")
}

function tableCellStyle(cell: TElement, ctx: TypstRenderContext): string[] {
  const args: string[] = []
  const background = normalizeColor(typeof cell.background === "string" ? cell.background : typeof cell.backgroundColor === "string" ? cell.backgroundColor : undefined)
  if ((typeof cell.background === "string" || typeof cell.backgroundColor === "string") && !background) {
    addDiagnostic(ctx, "Invalid table cell background color was ignored.")
  }
  if (background) args.push(`fill: rgb("${background}")`)
  if (cell.align === "center" || cell.align === "right" || cell.align === "left") args.push(`align: ${cell.align}`)
  return args
}

function renderTable(node: TElement, ctx: TypstRenderContext): string {
  const rows = Array.isArray(node.children) ? node.children : []
  let colCount = 0
  const cellStrings: string[] = []
  for (const row of rows) {
    const r = row as Record<string, unknown>
    if (!((r.type === "tr" || r.type === "table_row") && Array.isArray(r.children))) continue
    let currentRowCols = 0
    for (const rawCell of r.children) {
      const cell = rawCell as TElement
      const isHeader = cell.type === "th" || cell.type === "table_header_cell"
      const cellText = tableCellContent(cell, ctx)
      const rawColSpan = Number(cell.colSpan)
      const rawRowSpan = Number(cell.rowSpan)
      const colSpan = Number.isInteger(rawColSpan) && rawColSpan > 1 ? rawColSpan : 1
      const rowSpan = Number.isInteger(rawRowSpan) && rawRowSpan > 1 ? rawRowSpan : 1
      currentRowCols += colSpan
      const args = tableCellStyle(cell, ctx)
      if (colSpan > 1) args.push(`colspan: ${colSpan}`)
      if (rowSpan > 1) args.push(`rowspan: ${rowSpan}`)
      const content = isHeader ? `#strong[${cellText}]` : cellText
      cellStrings.push(args.length ? `table.cell(${args.join(", ")})[${content}]` : `[${content}]`)
    }
    colCount = Math.max(colCount, currentRowCols)
  }
  if (cellStrings.length === 0) {
    addDiagnostic(ctx, "Empty table rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty table]`
  }

  const variant = node.variant === "minimal" ? "minimal" : "default"
  const stroke = variant === "minimal"
    ? `stroke: (x, y) => if y == 0 { (bottom: 1pt + luma(170)) } else { none },`
    : `stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },`
  const table = `#table(
  columns: (${tableColumns(node, Math.max(1, colCount))}),
  inset: 7pt,
  ${stroke}
  ${cellStrings.join(",\n  ")}
)`
  const caption = captionText(node.caption, ctx)
  if (!caption) return table
  return `#figure(\n  ${table.slice(1).replace(/\n/g, "\n  ")},\n  caption: [${caption}],\n  supplement: [Table],\n)`
}

function renderEquation(node: TElement, ctx: TypstRenderContext): string {
  const tex = typeof node.texExpression === "string" ? node.texExpression : ""
  if (!tex.trim()) {
    addDiagnostic(ctx, "Empty equation rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty equation]`
  }
  const converted = convertLatexMathSafely(tex)
  if (!converted) {
    addDiagnostic(ctx, "Equation syntax could not be converted to Typst math; showing escaped source.")
    return escapeTypst(tex)
  }
  const caption = captionText(node.caption, ctx)
  const equation = `$ ${converted} $`
  if (caption) return `#figure(\n  ${equation},\n  caption: [${caption}],\n  supplement: [Equation],\n)`
  return equation
}

function renderCallout(node: TElement, ctx: TypstRenderContext): string {
  const variantName = typeof node.variant === "string" ? node.variant : "note"
  const variant = normalizeCalloutVariant(variantName)
  if (variantName !== variant && variantName !== "danger") addDiagnostic(ctx, `Unknown callout variant ${variantName}; using note.`)
  const palette = CALLOUT_VARIANTS[variant]
  const customBackground = typeof node.backgroundColor === "string" ? normalizeColor(node.backgroundColor) : undefined
  const fill = customBackground ?? palette.fill
  if (node.backgroundColor && !customBackground) addDiagnostic(ctx, "Invalid callout background color was ignored.")
  const icon = typeof node.icon === "string" ? node.icon : "💡"
  const inner = serializeBlockChildren(node, ctx) || `#text(fill: luma(115))[Empty callout]`
  return `#block(
  fill: rgb("${fill}"),
  stroke: (left: 3pt + rgb("${palette.accent}"), rest: 0.5pt + rgb("${palette.fill}")),
  inset: 10pt,
  radius: 6pt,
)[
  #grid(
    columns: (auto, 1fr),
    gutter: 8pt,
    [${escapeTypst(icon)}],
    [${inner.replace(/\n/g, "\n    ")}]
  )
]`
}

function renderToc(node: TElement): string {
  const title = typeof node.title === "string" ? node.title : "Table of Contents"
  return `#outline(title: [${escapeTypst(title)}])`
}

function renderPageBreak(): string {
  return `#pagebreak()`
}

function renderFigureImage(path: string, width: string, caption: string, align: unknown): string {
  const image = `#image("${safeMediaPath(path)}", width: ${width})`
  const body = caption
    ? `#figure(\n  ${image.slice(1)},\n  caption: [${caption}],\n  supplement: [Figure],\n)`
    : image
  return alignContent(body, align)
}

function renderImage(node: TElement, ctx: TypstRenderContext): string {
  const explicitImageId = typeof node._imageId === "string" ? node._imageId : ""
  const ext = typeof node._ext === "string" ? node._ext : "png"
  const url = typeof node.url === "string" ? node.url : typeof node.imageUrl === "string" ? node.imageUrl : ""
  const safeUrl = normalizeTypstUrl(url)
  if (url.trim() && !safeUrl) addDiagnostic(ctx, "Unsafe image URL was replaced with a visible fallback.")
  const fallbackId = typeof node.id === "string" ? node.id : ""
  const imageId = explicitImageId || (!url.trim() ? fallbackId : "")
  const path = imageId ? `/images/${imageId}.${ext}` : safeUrl
  if (!path) return visibleFallback(node, ctx, "Image unavailable")
  if (hasConfiguredValue(node.width) && safeWidth(node.width) === "100%") addDiagnostic(ctx, "Invalid image width was ignored.")
  return renderFigureImage(path, safeWidth(node.width), captionText(node.caption, ctx), node.align)
}

function renderPreparedImage(node: TElement, ctx: TypstRenderContext, kind: string): string {
  const imageId = typeof node._imageId === "string" ? node._imageId : ""
  const ext = typeof node._ext === "string" ? node._ext : "svg"
  if (imageId) {
    if (hasConfiguredValue(node.width) && safeWidth(node.width) === "100%") addDiagnostic(ctx, `Invalid ${kind.toLowerCase()} width was ignored.`)
    return renderFigureImage(`/images/${imageId}.${ext}`, safeWidth(node.width), captionText(node.caption, ctx), node.align)
  }
  const source = typeof node.source === "string" ? node.source.trim() : ""
  if (kind === "Mermaid" && source) {
    addDiagnostic(ctx, "Mermaid preview was unavailable; showing the source as a code block.")
    return `#block(fill: luma(245), inset: 7pt, stroke: 0.5pt + luma(205))[#text(size: 8pt)[${escapeTypst(sanitizeTypstText(source))}]]`
  }
  return visibleFallback(node, ctx, `${kind} unavailable`)
}

function renderMermaid(node: TElement, ctx: TypstRenderContext): string {
  return renderPreparedImage(node, ctx, "Mermaid")
}

function renderDrawing(node: TElement, ctx: TypstRenderContext): string {
  return renderPreparedImage(node, ctx, "Drawing")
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

function chartColor(dataset: any, index: number, ctx: TypstRenderContext): string {
  const value = typeof dataset?.color === "string" ? normalizeColor(dataset.color) : undefined
  if (typeof dataset?.color === "string" && !value) addDiagnostic(ctx, "Invalid chart color was ignored.")
  return value ? `rgb("${value}")` : chartDefaultColors[index % chartDefaultColors.length]
}

function renderBarChart(node: TElement, ctx: TypstRenderContext): string {
  const labels = Array.isArray(node.labels) ? node.labels.map((label) => String(label ?? "")) : []
  const rawDatasets = Array.isArray(node.datasets) ? node.datasets : []
  const datasets = rawDatasets.map((dataset: any, index: number) => ({
    label: typeof dataset?.label === "string" ? dataset.label : "Series",
    data: Array.from({ length: labels.length }, (_, labelIndex) => {
      const number = Number(dataset?.data?.[labelIndex])
      return Number.isFinite(number) ? number : 0
    }),
    color: chartColor(dataset, index, ctx),
  }))
  if (labels.length === 0 || datasets.length === 0) {
    addDiagnostic(ctx, "Empty chart rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty chart]`
  }

  const title = typeof node.title === "string" ? node.title : ""
  const allValues = datasets.flatMap((dataset) => dataset.data)
  const maxValue = Math.max(...allValues, 0)
  const minValue = Math.min(...allValues, 0)
  const range = Math.max(maxValue - minValue, 1)
  const plotW = 9
  const plotH = 4.5
  const groupW = plotW / labels.length
  const barW = (groupW * 0.7) / datasets.length
  const baseline = 0.5 + (maxValue / range) * plotH
  const showValues = node.showValues === true || node.showValueLabels === true
  const rawRadius = node.barRadius ?? node.barRoundness
  const radius = rawRadius === 0 ? 0 : Math.max(0, Math.min(safePositiveNumber(rawRadius, 1), 20))

  const lines: string[] = []
  lines.push(`stack(dir: ttb, spacing: 0pt)[`)
  if (title) {
    lines.push(`  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))${typstStr(title)}`)
    lines.push(`  #v(0.2cm)`)
  }
  lines.push(`  #block(width: 100%, height: ${(plotH + 1.5).toFixed(1)}cm, inset: 0pt, stroke: none)[`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, ${plotH}cm))]`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: ${baseline.toFixed(2)}cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (${plotW}cm, 0pt))]`)

  for (let i = 0; i <= 4; i++) {
    const y = 0.5 + i * (plotH / 4)
    const value = maxValue - (range * i) / 4
    lines.push(`    #place(top + left, dx: 2.5cm, dy: ${y.toFixed(2)}cm)[#line(stroke: 0.3pt + luma(220), end: (${plotW}cm, 0pt))]`)
    lines.push(`    #place(top + left, dx: 2.2cm, dy: ${(y - 0.12).toFixed(2)}cm)[#text(size: 7pt, fill: luma(140))[${Number.isInteger(value) ? value : value.toFixed(1)}]]`)
  }

  for (let i = 0; i < labels.length; i++) {
    const groupX = 2.5 + i * groupW
    for (let j = 0; j < datasets.length; j++) {
      const value = datasets[j].data[i] ?? 0
      const barHeight = Math.max((Math.abs(value) / range) * plotH, value === 0 ? 0.02 : 0.05)
      const x = groupX + groupW * 0.15 + j * barW
      const y = value >= 0 ? baseline - barHeight : baseline
      lines.push(`    #place(top + left, dx: ${x.toFixed(2)}cm, dy: ${y.toFixed(2)}cm)[`)
      lines.push(`      #rect(fill: ${datasets[j].color}, width: ${(barW * 0.85).toFixed(2)}cm, height: ${barHeight.toFixed(2)}cm, stroke: none, radius: ${radius.toFixed(2)}pt)`)
      if (showValues) lines.push(`      #place(top + left, dx: 0pt, dy: ${value >= 0 ? "-10pt" : `${(barHeight * 10 + 2).toFixed(1)}pt`})[#text(size: 6pt)[${value}]]`)
      lines.push(`    ]`)
    }
    const labelX = 2.5 + i * groupW + groupW * 0.5
    lines.push(`    #place(top + left, dx: ${(labelX - 0.5).toFixed(2)}cm, dy: ${(0.5 + plotH + 0.3).toFixed(2)}cm)[#text(size: 7pt, fill: luma(120))${typstStr(labels[i])}]`)
  }

  if (datasets.length > 1) {
    for (let index = 0; index < datasets.length; index++) {
      const x = 2.5 + index * 4
      lines.push(`    #place(top + left, dx: ${x.toFixed(1)}cm, dy: 0.1cm)[#rect(fill: ${datasets[index].color}, width: 0.3cm, height: 0.3cm, stroke: none, radius: 0.5pt) #text(size: 7pt, fill: luma(120))${typstStr(datasets[index].label)}]`)
    }
  }
  lines.push(`  ]`)
  lines.push(`]`)

  const chart = lines.join("\n")
  const caption = captionText(node.caption, ctx)
  return caption ? `#figure(\n  [${chart.replace(/\n/g, "\n  ")}],\n  caption: [${caption}],\n  supplement: [Figure],\n)` : chart
}

function renderProblem(node: TElement, ctx: TypstRenderContext): string {
  const numberStr = typeof node.number === "string" ? node.number : ""
  const title = numberStr ? `Problem ${numberStr}` : "Problem"
  const inner = serializeBlockChildren(node, ctx) || `#text(fill: luma(115))[Empty problem]`
  return `#block(
  fill: rgb("#fefce8"),
  stroke: (left: 3pt + rgb("#eab308"), rest: 0.5pt + rgb("#fef08c")),
  inset: 10pt,
  radius: (right: 4pt),
)[
  #text(weight: "bold", fill: rgb("#a16207"))[${escapeTypst(title)}]
  #v(4pt)
  ${inner.replace(/\n/g, "\n  ")}
]`
}

function renderDefinition(node: TElement, ctx: TypstRenderContext): string {
  const title = typeof node.title === "string" ? node.title : typeof node.term === "string" ? node.term : "Definition"
  const inner = serializeBlockChildren(node, ctx) || (typeof node.definition === "string" ? escapeTypst(node.definition) : `#text(fill: luma(115))[Empty definition]`)
  return `#block(
  fill: rgb("#f0fdf4"),
  stroke: (left: 3pt + rgb("#22c55e"), rest: 0.5pt + rgb("#bbf7d0")),
  inset: 10pt,
  radius: (right: 4pt),
)[
  #text(weight: "bold", fill: rgb("#15803d"))[${escapeTypst(title)}]
  #v(4pt)
  ${inner.replace(/\n/g, "\n  ")}
]`
}

function renderToggle(node: TElement, ctx: TypstRenderContext): string {
  const inner = serializeBlockChildren(node, ctx) || `#text(fill: luma(115))[Empty toggle]`
  return `#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 2.5pt + rgb("#94a3b8"), rest: 0.5pt + rgb("#e2e8f0")),
  inset: (x: 10pt, y: 8pt),
  radius: (right: 4pt),
)[
  #text(fill: rgb("#64748b"))[▾ ] ${inner.replace(/\n/g, "\n  ")}
]`
}

function columnWidth(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(value)
  if (typeof value === "string") {
    const match = value.trim().match(/^(\d+(?:\.\d+)?)%$/)
    if (match) return match[1]
    const numeric = Number(value)
    if (Number.isFinite(numeric) && numeric > 0) return String(numeric)
  }
  return "1"
}

function renderColumnGroup(node: TElement, ctx: TypstRenderContext): string {
  const cols = (Array.isArray(node.children) ? node.children : []).filter((child) => child && typeof child === "object") as TElement[]
  if (cols.length === 0) return visibleFallback(node, ctx, "Empty column group")
  const widths = cols.map((column) => columnWidth(column.width))
  const total = widths.reduce((sum, value) => sum + Number(value), 0)
  const columns = widths.map((value) => `${((Number(value) / total) * cols.length).toFixed(4)}fr`).join(", ")
  const bodies = cols.map((column) => `[#block[${serializeBlockChildren(column, ctx).replace(/\n/g, "\n  ")}]]`)
  return `#grid(\n  columns: (${columns}),\n  gutter: 12pt,\n  ${bodies.join(",\n  ")}\n)`
}

function mediaLinkCard(node: TElement, kind: string, ctx: TypstRenderContext): string {
  const record = node as Record<string, unknown>
  const caption = captionText(record.caption, ctx)
  const rawName = typeof record.name === "string" && record.name ? record.name : ""
  const name = rawName ? escapeTypst(rawName) : caption || escapeTypst(`${kind} media`)
  const rawUrl = typeof record.url === "string" ? record.url : typeof record.href === "string" ? record.href : ""
  const url = normalizeTypstUrl(rawUrl)
  if (rawUrl.trim() && !url) addDiagnostic(ctx, `${kind} media URL was unsafe; the card is not clickable.`)
  const title = url ? `#link("${escapeTypstString(url)}")[${name}]` : name
  const details = rawName && caption ? `\n  #text(size: 8pt, fill: luma(110))[${caption}]` : ""
  if (!url) addDiagnostic(ctx, `${kind} media has no URL; rendered as a labeled fallback.`)
  return `#block(fill: luma(247), stroke: 0.5pt + luma(205), inset: 8pt, radius: 4pt)[
  #strong[${escapeTypst(kind)}]
  #h(4pt)
  ${title}${details}
]`
}

function renderPlaceholder(node: TElement, ctx: TypstRenderContext): string {
  const content = typeof node.name === "string" && node.name ? node.name : typeof node.content === "string" && node.content ? node.content : "Upload pending"
  addDiagnostic(ctx, "Pending media placeholder was rendered as a status card.", "info")
  return `#block(fill: luma(247), stroke: (paint: luma(180), thickness: 0.5pt, dash: "dashed"), inset: 8pt, radius: 4pt)[#text(fill: luma(110))[${escapeTypst(content)}]]`
}

function renderFootnoteDefinition(): string {
  return ""
}

function renderPassthroughNode(node: TElement, ctx: TypstRenderContext): string {
  return serializeBlockChildren(node, ctx)
}

export function isListNode(node: TElement): boolean {
  return (typeof node.listStyleType === "string" && node.listStyleType.length > 0)
    || node.type === "li"
    || node.type === "lic"
}

export function isSameListRun(first: TElement, next: TElement): boolean {
  return isListNode(next)
    && Number(first.indent ?? 0) === Number(next.indent ?? 0)
    && String(first.listStyleType ?? "disc") === String(next.listStyleType ?? "disc")
    && Boolean(first.listRestart) === Boolean(next.listRestart)
    && (first.listStart === undefined || next.listStart === undefined || Number(first.listStart) === Number(next.listStart))
}

function listMarker(style: string): string {
  if (style === "none") return "none"
  switch (style) {
    case "circle": return "◦"
    case "square": return "▪"
    case "disclosure-open": return "▾"
    case "disclosure-closed": return "▸"
    case "todo": return "☐"
    default: return "•"
  }
}

function listNumbering(style: string): string {
  switch (style) {
    case "lower-alpha": return "a."
    case "upper-alpha": return "A."
    case "lower-roman": return "i."
    case "upper-roman": return "I."
    case "lower-greek": return "α."
    case "decimal-leading-zero": return "01."
    default: return "1."
  }
}

function listItemContent(node: TElement, ctx: TypstRenderContext): string {
  const children = Array.isArray(node.children) ? node.children : []
  const hasBlockChild = children.some((child) => {
    if (!child || typeof child !== "object" || "text" in (child as Record<string, unknown>)) return false
    const type = (child as Record<string, unknown>).type
    return typeof type === "string" && !INLINE_NODE_TYPES.has(type)
  })
  const content = hasBlockChild
    ? serializeBlockChildren(node, ctx)
    : serializeInline(children as unknown[], ctx)
  const style = typeof node.listStyleType === "string" ? node.listStyleType : "disc"
  const checked = style === "todo" ? (node.checked === true ? "☑ " : "☐ ") : ""
  return `${checked}${content || "#text(fill: luma(115))[Empty list item]"}`
}

function renderListGroup(nodes: TElement[], ctx: TypstRenderContext, contents: string[] = nodes.map((node) => listItemContent(node, ctx))): string {
  const first = nodes[0]
  const rawStyle = typeof first.listStyleType === "string" ? first.listStyleType : "disc"
  const style = UNORDERED_LIST_STYLES.has(rawStyle) || ORDERED_LIST_STYLES.has(rawStyle) || rawStyle === "todo"
    ? rawStyle
    : "disc"
  if (style !== rawStyle) addDiagnostic(ctx, `Unknown list style ${rawStyle}; using a bullet list.`)
  const indent = Math.max(0, Number(first.indent) || 0)
  const options = [`indent: ${Math.max(1, 1.2 + indent * 1.2)}em`]
  const isUnordered = UNORDERED_LIST_STYLES.has(style) || style === "todo" || style === "bullet"
  if (isUnordered) {
    options.push(`marker: ${style === "todo" || style === "none" ? "none" : `[${listMarker(style)}]`}`)
    return `#list(${options.join(", ")})${nodes.map((node, index) => `[${contents[index] ?? listItemContent(node, ctx)}]`).join("\n")}`
  }
  options.push(`numbering: "${escapeTypstString(listNumbering(style))}"`)
  const start = Number(first.listStart)
  if (Number.isInteger(start) && start > 0) options.push(`start: ${start}`)
  return `#enum(${options.join(", ")})${nodes.map((node, index) => `[${contents[index] ?? listItemContent(node, ctx)}]`).join("\n")}`
}

type ListClusterResult = { output: string; count: number }

function renderListCluster(nodes: TElement[], ctx: TypstRenderContext): ListClusterResult {
  if (nodes.length === 0 || !isListNode(nodes[0])) return { output: "", count: 0 }
  const firstLevel = Math.max(0, Number(nodes[0].indent) || 0)
  const firstStyle = String(nodes[0].listStyleType ?? "disc")
  const group: TElement[] = []
  const nestedByItem: Array<string | undefined> = []
  let index = 0
  while (index < nodes.length) {
    const node = nodes[index]
    const level = Math.max(0, Number(node.indent) || 0)
    if (!isListNode(node) || level < firstLevel) break
    if (level > firstLevel) break
    if (group.length > 0 && !isSameListRun(group[0], node)) break
    if (group.length === 0 && String(node.listStyleType ?? "disc") !== firstStyle) break
    group.push(node)
    nestedByItem.push(undefined)
    index += 1
    if (index < nodes.length) {
      const nextLevel = Math.max(0, Number(nodes[index].indent) || 0)
      if (nextLevel > firstLevel) {
        const nested = renderListCluster(nodes.slice(index), ctx)
        if (nested.count > 0) {
          // Nested lists are rendered inside the preceding item's body.
          nestedByItem[nestedByItem.length - 1] = nested.output
          index += nested.count
        }
      }
    }
  }

  const renderedNodes = group.map((node, itemIndex) => {
    const nested = nestedByItem[itemIndex]
    const content = listItemContent(node, ctx)
    return nested ? `${content}\n${nested.replace(/\n/g, "\n  ")}` : content
  })
  const output = renderListGroup(group, ctx, renderedNodes)
  return { output, count: index }
}

function renderListRun(nodes: TElement[], ctx: TypstRenderContext): string {
  const outputs: string[] = []
  let index = 0
  while (index < nodes.length) {
    const cluster = renderListCluster(nodes.slice(index), ctx)
    if (cluster.count === 0) break
    outputs.push(cluster.output)
    index += cluster.count
  }
  return outputs.join("\n\n")
}

export function serializeListRun(nodes: TElement[], ctx: TypstRenderContext): string {
  return renderListRun(nodes, ctx)
}

const nodeRenderers: Record<string, TypstRenderer> = {
  p: renderParagraph,
  paragraph: renderParagraph,
  h1: renderHeading,
  h2: renderHeading,
  h3: renderHeading,
  h4: renderHeading,
  h5: renderHeading,
  h6: renderHeading,
  blockquote: renderBlockquote,
  hr: renderHr,
  code_block: renderCodeBlock,
  code_line: renderPassthroughNode,
  code_syntax: renderPassthroughNode,
  li: (node, ctx) => renderListRun([node], ctx),
  lic: (node, ctx) => renderListRun([node], ctx),
  table: renderTable,
  tr: renderPassthroughNode,
  table_row: renderPassthroughNode,
  td: renderPassthroughNode,
  th: renderPassthroughNode,
  table_cell: renderPassthroughNode,
  table_header_cell: renderPassthroughNode,
  equation: renderEquation,
  callout: renderCallout,
  toc: renderToc,
  pagebreak: renderPageBreak,
  page_break: renderPageBreak,
  img: renderImage,
  image: renderImage,
  video: (node, ctx) => mediaLinkCard(node, "Video", ctx),
  audio: (node, ctx) => mediaLinkCard(node, "Audio", ctx),
  file: (node, ctx) => mediaLinkCard(node, "File", ctx),
  media_embed: (node, ctx) => mediaLinkCard(node, "Embed", ctx),
  placeholder: renderPlaceholder,
  mermaid: renderMermaid,
  drawing: renderDrawing,
  barchart: renderBarChart,
  chart: renderBarChart,
  problem: renderProblem,
  problem_question: (node, ctx) => serializeBlockChildren(node, ctx),
  problem_solution: (node, ctx) => `#v(4pt)\n#text(weight: "medium", fill: rgb("#713f12"))[Solution:]\n#v(2pt)\n${serializeBlockChildren(node, ctx)}`,
  definition: renderDefinition,
  definition_title: (node, ctx) => serializeBlockChildren(node, ctx),
  definition_content: (node, ctx) => serializeBlockChildren(node, ctx),
  toggle: renderToggle,
  column_group: renderColumnGroup,
  column: (node, ctx) => serializeBlockChildren(node, ctx),
  footnoteDefinition: renderFootnoteDefinition,
  footnote_definition: renderFootnoteDefinition,
  footnoteInput: (node, ctx) => visibleFallback(node, ctx, "Footnote input unavailable in PDF"),
}

function renderInlineNode(node: TElement, ctx: TypstRenderContext): string {
  return serializeInline([node], ctx)
}

for (const inlineType of TYPST_INLINE_TYPES) {
  nodeRenderers[inlineType] = renderInlineNode
}

export const typstNodeRenderers = nodeRenderers

export function renderNode(node: TElement, ctx: TypstRenderContext): string {
  if (!node || typeof node !== "object") return ""
  const renderer = typeof node.type === "string" ? nodeRenderers[node.type] : undefined
  let output: string
  if (renderer) {
    output = renderer(node, ctx)
  } else if (KNOWN_PASSTHROUGH_TYPES.has(String(node.type))) {
    output = serializeBlockChildren(node, ctx)
  } else {
    const detail = isTypstContractType(node.type)
      ? `Typst contract type ${node.type} has no renderer`
      : undefined
    output = visibleFallback(node, ctx, detail)
  }
  output = applyBlockStyles(output, node, ctx)
  if (typeof node.fontFamily === "string" && node.fontFamily) {
    output = applyBlockFont(output, node.fontFamily)
  }
  return output
}
