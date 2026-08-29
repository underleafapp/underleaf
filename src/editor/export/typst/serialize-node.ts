import type { TElement } from "platejs"
import { escapeTypst, escapeTypstString, sanitizeTypstText, typstStr } from "@/lib/templates/escape-typst"
import { applyBlockFont } from "@/lib/templates/render"
import { convertLatexMathSafely, serializeInline } from "./serialize-text"
import type { TypstRenderContext, TypstRenderer } from "./types"

function serializeChildren(node: TElement, ctx: TypstRenderContext): string {
  if (!node.children || !Array.isArray(node.children)) return ""
  return node.children
    .map((child) => {
      if (child === null || child === undefined || typeof child !== "object") return ""
      const el = child as Record<string, unknown>
      if (typeof el.text === "string") {
        return serializeInline([child], ctx)
      }
      return renderNode(child as TElement, ctx)
    })
    .join("\n\n")
}

function alignContent(content: string, align?: unknown): string {
  if (typeof align !== "string" || !align || align === "left") return content
  if (align === "justify") {
    return `#set par(justify: true)\n${content}`
  }
  if (align === "center" || align === "right") {
    return `#align(${align})[\n  ${content.replace(/\n/g, "\n  ")}\n]`
  }
  return content
}

function renderParagraph(node: TElement, ctx: TypstRenderContext): string {
  const inline = serializeInline(node.children as unknown[], ctx)
  const indent = typeof node.indent === "number" ? node.indent : 0
  const listType = typeof node.listStyleType === "string" ? node.listStyleType : undefined

  if (listType === "disc" || listType === "bullet") {
    const indentSpaces = "  ".repeat(Math.max(0, indent - 1))
    return `${indentSpaces}- ${inline}`
  }

  if (listType === "decimal" || listType === "number") {
    const indentSpaces = "  ".repeat(Math.max(0, indent - 1))
    return `${indentSpaces}+ ${inline}`
  }

  if (listType === "todo") {
    const indentSpaces = "  ".repeat(Math.max(0, indent - 1))
    const check = node.checked ? "[x]" : "[ ]"
    return `${indentSpaces}- ${check} ${inline}`
  }

  return alignContent(inline, node.align)
}

function renderHeading(node: TElement, ctx: TypstRenderContext): string {
  const inline = serializeInline(node.children as unknown[], ctx)
  const level = node.type === "h1" ? 1
    : node.type === "h2" ? 2
    : node.type === "h3" ? 3
    : node.type === "h4" ? 4
    : node.type === "h5" ? 5
    : 6
  const prefix = "=".repeat(level)
  return `${prefix} ${inline}`
}

function renderBlockquote(node: TElement, ctx: TypstRenderContext): string {
  const inner = serializeChildren(node, ctx)
  return `#block(
  fill: luma(248),
  inset: (x: 12pt, y: 8pt),
  stroke: (left: 2.5pt + rgb("#3b82f6")),
  radius: (right: 4pt),
)[\n  ${inner.replace(/\n/g, "\n  ")}\n]`
}

function renderHr(): string {
  return `#line(length: 100%, stroke: 0.5pt + luma(180))`
}

function renderCodeBlock(node: TElement): string {
  const lang = typeof node.lang === "string" ? node.lang.replace(/[^A-Za-z0-9_+#.-]/g, "") : ""
  const lines: string[] = []
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const c = child as Record<string, unknown>
      if (c.type === "code_line" && Array.isArray(c.children)) {
        lines.push(c.children.map((leaf: any) => leaf.text || "").join(""))
      } else if (typeof c.text === "string") {
        lines.push(c.text)
      }
    }
  }
  const rawCode = sanitizeTypstText(lines.join("\n"))
  let longestRun = 0
  for (const match of rawCode.matchAll(/`+/g)) longestRun = Math.max(longestRun, match[0].length)
  const fence = "`".repeat(Math.max(3, longestRun + 1))
  return `${fence}${lang}\n${rawCode}\n${fence}`
}

function renderTable(node: TElement, ctx: TypstRenderContext): string {
  const rows = Array.isArray(node.children) ? node.children : []
  let colCount = 1
  const cellStrings: string[] = []

  for (const row of rows) {
    const r = row as Record<string, unknown>
    if ((r.type === "tr" || r.type === "table_row") && Array.isArray(r.children)) {
      let currentRowCols = 0
      for (const cell of r.children) {
        const c = cell as TElement
        const isHeader = c.type === "th" || c.type === "table_header_cell"
        const cellText = serializeChildren(c, ctx) || serializeInline(c.children as unknown[], ctx)
        const colSpan = typeof c.colSpan === "number" && c.colSpan > 1 ? c.colSpan : 1
        const rowSpan = typeof c.rowSpan === "number" && c.rowSpan > 1 ? c.rowSpan : 1
        currentRowCols += colSpan

        const cellContent = isHeader ? `[*${cellText}*]` : `[${cellText}]`
        if (colSpan > 1 || rowSpan > 1) {
          const args: string[] = []
          if (colSpan > 1) args.push(`colspan: ${colSpan}`)
          if (rowSpan > 1) args.push(`rowspan: ${rowSpan}`)
          cellStrings.push(`table.cell(${args.join(", ")}, ${cellContent})`)
        } else {
          cellStrings.push(cellContent)
        }
      }
      colCount = Math.max(colCount, currentRowCols)
    }
  }

  if (cellStrings.length === 0) {
    return ""
  }

  const colsDef = Array(colCount).fill("1fr").join(", ")
  return `#table(
  columns: (${colsDef}),
  inset: 7pt,
  stroke: (x, y) => if y == 0 { (bottom: 1.5pt + rgb("#1e293b")) } else { 0.5pt + luma(210) },
  ${cellStrings.join(",\n  ")}
)`
}

function renderEquation(node: TElement): string {
  const tex = typeof node.texExpression === "string" ? node.texExpression : ""
  if (!tex.trim()) return ""
  const converted = convertLatexMathSafely(tex)
  if (!converted) return escapeTypst(tex)
  const caption = typeof node.caption === "string" ? node.caption.trim() : ""
  if (caption) {
    return `#figure(
  $ ${converted} $,
  caption: [${escapeTypst(caption)}],
  supplement: [Equation],
)`
  }
  return `$ ${converted} $`
}

function renderCallout(node: TElement, ctx: TypstRenderContext): string {
  const icon = typeof node.icon === "string" ? node.icon : "💡"
  const inner = serializeChildren(node, ctx)
  return `#block(
  fill: rgb("#f8fafc"),
  stroke: 0.5pt + rgb("#cbd5e1"),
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

function safeWidth(value: unknown): string {
  if (typeof value !== "string") return "100%"
  const width = value.trim()
  return /^(?:\d+(?:\.\d+)?)(?:%|pt|cm|mm|in|em|fr)$/.test(width) ? width : "100%"
}

function safeMediaPath(path: string): string {
  return escapeTypstString(path)
}

function renderImage(node: TElement): string {
  const explicitImageId = typeof node._imageId === "string" ? node._imageId : ""
  const ext = typeof node._ext === "string" ? node._ext : "png"
  const url = typeof node.url === "string" ? node.url : ""
  const fallbackId = typeof node.id === "string" ? node.id : ""
  const imageId = explicitImageId || (!url ? fallbackId : "")
  const width = safeWidth(node.width)
  const caption = typeof node.caption === "string" ? node.caption.trim() : ""

  const path = imageId ? `/images/${imageId}.${ext}` : url
  if (!path) return ""

  const imgStr = `image("${safeMediaPath(path)}", width: ${width})`
  if (caption) {
    return `#figure(
  ${imgStr},
  caption: [${escapeTypst(caption)}],
  supplement: [Figure],
)`
  }
  return `#${imgStr}`
}

function renderMermaid(node: TElement): string {
  const imageId = typeof node._imageId === "string" ? node._imageId : typeof node.id === "string" ? node.id : ""
  const ext = typeof node._ext === "string" ? node._ext : "svg"
  const width = safeWidth(node.width)
  const caption = typeof node.caption === "string" ? node.caption.trim() : ""

  if (imageId) {
    const path = `/images/${imageId}.${ext}`
    const imgStr = `image("${safeMediaPath(path)}", width: ${width})`
    if (caption) {
      return `#figure(
  ${imgStr},
  caption: [${escapeTypst(caption)}],
  supplement: [Figure],
)`
    }
    return `#${imgStr}`
  }

  const source = typeof node.source === "string" ? node.source.trim() : ""
  if (!source) return ""
  return `/* Mermaid diagram: */\n` + source.split("\n").map((l) => `// ${l}`).join("\n")
}

function renderDrawing(node: TElement): string {
  const imageId = typeof node._imageId === "string" ? node._imageId : typeof node.id === "string" ? node.id : ""
  const ext = typeof node._ext === "string" ? node._ext : "svg"
  const width = safeWidth(node.width)
  const caption = typeof node.caption === "string" ? node.caption.trim() : ""

  if (imageId) {
    const path = `/images/${imageId}.${ext}`
    const imgStr = `image("${safeMediaPath(path)}", width: ${width})`
    if (caption) {
      return `#figure(
  ${imgStr},
  caption: [${escapeTypst(caption)}],
  supplement: [Figure],
)`
    }
    return `#${imgStr}`
  }
  return ""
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

function renderBarChart(node: TElement): string {
  const labels = Array.isArray(node.labels) ? node.labels : []
  const datasets = Array.isArray(node.datasets) ? node.datasets : []
  if (labels.length === 0 || datasets.length === 0) return ""

  const title = typeof node.title === "string" ? node.title : ""
  const n = labels.length
  const ns = datasets.length
  const pal = chartDefaultColors
  const allVals = datasets.flatMap((d: any) => (Array.isArray(d.data) ? d.data : []).map((v: any) => Number(v) || 0))
  const maxVal = Math.max(...allVals, 1)
  const plotW = 9
  const plotH = 4.5
  const gw = plotW / n
  const bw = (gw * 0.7) / ns

  const lines: string[] = []
  lines.push(`stack(dir: ttb, spacing: 0pt)[`)
  if (title) {
    lines.push(`  #text(size: 11pt, weight: "bold", fill: rgb("#1F2937"))${typstStr(title)}`)
    lines.push(`  #v(0.2cm)`)
  }
  lines.push(`  #block(width: 100%, height: ${(plotH + 1.5).toFixed(1)}cm, inset: 0pt, stroke: none)[`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: 0.5cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (0pt, ${plotH}cm))]`)
  lines.push(`    #place(top + left, dx: 2.5cm, dy: ${(0.5 + plotH).toFixed(1)}cm)[#line(stroke: 0.6pt + rgb("#374151"), end: (${plotW}cm, 0pt))]`)

  for (let i = 0; i <= 4; i++) {
    const y = 0.5 + i * (plotH / 4)
    const val = (maxVal * (4 - i)) / 4
    lines.push(`    #place(top + left, dx: 2.5cm, dy: ${y.toFixed(2)}cm)[#line(stroke: 0.3pt + luma(220), end: (${plotW}cm, 0pt))]`)
    lines.push(`    #place(top + left, dx: 2.2cm, dy: ${(y - 0.12).toFixed(2)}cm)[#text(size: 7pt, fill: luma(140))[${Math.round(val)}]]`)
  }

  for (let i = 0; i < n; i++) {
    const gx = 2.5 + i * gw
    for (let j = 0; j < ns; j++) {
      const v = Number(datasets[j]?.data?.[i]) || 0
      const bh = Math.max((v / maxVal) * plotH, 0.05)
      const bx = gx + gw * 0.15 + j * bw
      lines.push(`    #place(top + left, dx: ${bx.toFixed(2)}cm, dy: ${(0.5 + plotH - bh).toFixed(2)}cm)[`)
      lines.push(`      #rect(fill: ${pal[j % pal.length]}, width: ${(bw * 0.85).toFixed(2)}cm, height: ${bh.toFixed(2)}cm, stroke: none, radius: 1pt)`)
      lines.push(`    ]`)
    }
    const lx = 2.5 + i * gw + gw * 0.5
    lines.push(`    #place(top + left, dx: ${(lx - 0.5).toFixed(2)}cm, dy: ${(0.5 + plotH + 0.3).toFixed(2)}cm)[`)
    lines.push(`      #text(size: 7pt, fill: luma(120))${typstStr(String(labels[i]))}`)
    lines.push(`    ]`)
  }

  if (ns > 1) {
    for (let j = 0; j < ns; j++) {
      const lx = 2.5 + j * 4
      lines.push(`    #place(top + left, dx: ${lx.toFixed(1)}cm, dy: 0.1cm)[#rect(fill: ${pal[j % pal.length]}, width: 0.3cm, height: 0.3cm, stroke: none, radius: 0.5pt) #text(size: 7pt, fill: luma(120))${typstStr(String(datasets[j]?.label || ""))}]`)
    }
  }

  lines.push(`  ]`)
  lines.push(`]`)
  return lines.join("\n")
}

function renderProblem(node: TElement, ctx: TypstRenderContext): string {
  const numberStr = typeof node.number === "string" ? node.number : ""
  const title = numberStr ? `Problem ${numberStr}` : "Problem"
  const inner = serializeChildren(node, ctx)
  return `#block(
  fill: rgb("#fefce8"),
  stroke: (left: 3pt + rgb("#eab308"), rest: 0.5pt + rgb("#fef08a")),
  inset: 10pt,
  radius: (right: 4pt),
)[
  #text(weight: "bold", fill: rgb("#a16207"))[${escapeTypst(title)}]
  #v(4pt)
  ${inner.replace(/\n/g, "\n  ")}
]`
}

function renderDefinition(node: TElement, ctx: TypstRenderContext): string {
  const title = typeof node.title === "string" ? node.title : "Definition"
  const inner = serializeChildren(node, ctx)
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
  const inner = serializeChildren(node, ctx)
  return `#block(
  fill: rgb("#f8fafc"),
  stroke: (left: 2.5pt + rgb("#94a3b8"), rest: 0.5pt + rgb("#e2e8f0")),
  inset: (x: 10pt, y: 8pt),
  radius: (right: 4pt),
)[
  #text(fill: rgb("#64748b"))[▶ ] ${inner.replace(/\n/g, "\n  ")}
]`
}

function renderColumnGroup(node: TElement, ctx: TypstRenderContext): string {
  const cols = (node.children as TElement[]) || []
  if (cols.length === 0) return ""
  const colCount = cols.length
  const colsDef = Array(colCount).fill("1fr").join(", ")
  const colBodies = cols.map((col) => `[\n  ${serializeChildren(col, ctx).replace(/\n/g, "\n  ")}\n]`)
  return `#grid(
  columns: (${colsDef}),
  gutter: 12pt,
  ${colBodies.join(",\n  ")}
)`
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
  table: renderTable,
  equation: renderEquation,
  callout: renderCallout,
  toc: renderToc,
  pagebreak: renderPageBreak,
  page_break: renderPageBreak,
  img: renderImage,
  image: renderImage,
  mermaid: renderMermaid,
  drawing: renderDrawing,
  barchart: renderBarChart,
  chart: renderBarChart,
  problem: renderProblem,
  problem_question: (node, ctx) => serializeChildren(node, ctx),
  problem_solution: (node, ctx) => `#v(4pt)\n#text(weight: "medium", fill: rgb("#713f12"))[Solution:]\n#v(2pt)\n${serializeChildren(node, ctx)}`,
  definition: renderDefinition,
  definition_title: (node, ctx) => serializeChildren(node, ctx),
  definition_content: (node, ctx) => serializeChildren(node, ctx),
  toggle: renderToggle,
  column_group: renderColumnGroup,
  column: (node, ctx) => serializeChildren(node, ctx),
}

export function renderNode(node: TElement, ctx: TypstRenderContext): string {
  if (!node || typeof node !== "object") return ""
  const renderer = typeof node.type === "string" ? nodeRenderers[node.type] : undefined
  let output = renderer ? renderer(node, ctx) : serializeChildren(node, ctx)
  if (typeof node.fontFamily === "string" && node.fontFamily) {
    output = applyBlockFont(output, node.fontFamily)
  }
  return output
}
