import type { TElement } from "platejs"
import { addDiagnostic, captionText } from "./render-common"
import { serializeInline } from "./serialize-text"
import type { TableNode } from "./node-types"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

function tableCellContent(cell: TElement, ctx: TypstRenderContext): string {
  return ctx.services?.serializeBlockChildren(cell, ctx) || serializeInline(cell.children, ctx)
}

function tableColumns(node: TableNode, count: number): string {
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
  const record = cell as Record<string, unknown>
  const rawBackground = typeof record.background === "string" ? record.background : record.backgroundColor
  const background = typstWriter.color(rawBackground)
  const args: string[] = []
  if ((typeof record.background === "string" || typeof record.backgroundColor === "string") && !background) {
    addDiagnostic(ctx, "Invalid table cell background color was ignored.")
  }
  if (background) args.push(`fill: rgb("${background}")`)
  if (record.align === "center" || record.align === "right" || record.align === "left") args.push(`align: ${record.align}`)
  return args
}

export function renderTable(node: TElement, ctx: TypstRenderContext): string {
  const record = node as TableNode
  const rows = Array.isArray(record.children) ? record.children : []
  let colCount = 0
  const cellStrings: string[] = []
  const occupiedUntil: number[] = []
  let rowIndex = 0
  for (const row of rows) {
    const rowRecord = row as Record<string, unknown>
    if (!((rowRecord.type === "tr" || rowRecord.type === "table_row") && Array.isArray(rowRecord.children))) continue
    let currentRowCols = 0
    for (const rawCell of rowRecord.children) {
      const cell = rawCell as TElement
      const cellRecord = cell as Record<string, unknown>
      const isHeader = cellRecord.type === "th" || cellRecord.type === "table_header_cell"
      const cellText = tableCellContent(cell, ctx)
      const rawColSpan = Number(cellRecord.colSpan)
      const rawRowSpan = Number(cellRecord.rowSpan)
      const colSpan = Number.isInteger(rawColSpan) && rawColSpan > 1 ? Math.min(rawColSpan, 100) : 1
      const rowSpan = Number.isInteger(rawRowSpan) && rawRowSpan > 1 ? Math.min(rawRowSpan, 100) : 1
      if (rawColSpan > 100 || rawRowSpan > 100) addDiagnostic(ctx, "Table spans above 100 were limited for PDF export.")
      while (Array.from({ length: colSpan }, (_, offset) => occupiedUntil[currentRowCols + offset] ?? 0).some((until) => until > rowIndex)) currentRowCols++
      const columnIndex = currentRowCols
      for (let offset = 0; offset < colSpan; offset++) occupiedUntil[columnIndex + offset] = rowIndex + rowSpan
      currentRowCols += colSpan
      const args = [`x: ${columnIndex}`, `y: ${rowIndex}`, ...tableCellStyle(cell, ctx)]
      if (colSpan > 1) args.push(`colspan: ${colSpan}`)
      if (rowSpan > 1) args.push(`rowspan: ${rowSpan}`)
      const content = isHeader ? `#strong[${cellText}]` : cellText
      cellStrings.push(args.length ? `table.cell(${args.join(", ")})[${content}]` : `[${content}]`)
    }
    colCount = Math.max(colCount, currentRowCols)
    rowIndex++
  }
  if (cellStrings.length === 0) {
    addDiagnostic(ctx, "Empty table rendered as a visible placeholder.")
    return `#text(fill: luma(115))[Empty table]`
  }
  const variant = record.variant === "minimal" ? "minimal" : "default"
  const accentColor = typstWriter.color(ctx.options.publishing?.accentColor)
  const headerStroke = accentColor ? `bottom: 1.5pt + rgb("${accentColor}")` : `bottom: 1.5pt + rgb("#1e293b")`
  const bodyStroke = accentColor ? `0.5pt + rgb("${accentColor}")` : `0.5pt + luma(210)`
  const stroke = variant === "minimal"
    ? `stroke: (x, y) => if y == 0 { (bottom: 1pt + luma(170)) } else { none },`
    : `stroke: (x, y) => if y == 0 { (${headerStroke}) } else { ${bodyStroke} },`
  const table = `#table(
  columns: (${tableColumns(record, Math.max(1, colCount))}),
  inset: 7pt,
  ${stroke}
  ${cellStrings.join(",\n  ")}
)`
  const caption = captionText(record.caption, ctx)
  return caption ? `#figure(\n  ${table.slice(1).replace(/\n/g, "\n  ")},\n  caption: [${caption}],\n  supplement: [Table],\n)` : table
}
