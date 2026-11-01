import type { TElement } from "platejs"
import { addDiagnostic, captionText } from "./render-common"
import { serializeInline } from "./serialize-text"
import type { TableNode } from "./node-types"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"
import { documentNodeText } from "../node-utils"
import { referenceLabel } from "./render-references"
import { tableCheck } from "./layout-probes"

/** The longest words of a cell's text, which cannot wrap and so set the narrowest a column can be. */
function longestWords(cell: TElement): string[] {
  return documentNodeText(cell).split(/\s+/).filter((word) => word.length > 8).sort((a, b) => b.length - a.length).slice(0, 2).map((word) => typstWriter.text(word))
}

/** Absolute track widths (the only ones that can force overflow); fractional and percentage tracks need nothing. */
function fixedColumnWidths(node: TableNode, count: number): string[] {
  const sizes = Array.isArray(node.colSizes) ? node.colSizes : []
  return Array.from({ length: count }, (_, index) => {
    const value = sizes[index]
    return typeof value === "string" && /^\d+(?:\.\d+)?(?:pt|cm|mm|in|em)$/.test(value.trim()) ? value.trim() : "0pt"
  })
}

function tableCellContent(cell: TElement, ctx: TypstRenderContext): string {
  return ctx.services ? ctx.services.serializeBlockChildren(cell, ctx) : serializeInline(cell.children, ctx)
}

function tableColumns(node: TableNode, count: number): string {
  const sizes = Array.isArray(node.colSizes) ? node.colSizes : []
  const columns = Array.from({ length: count }, (_, index) => {
    const value = sizes[index]
    const size = typeof value === "number" ? value : Number(value)
    // Plate stores CSS pixels. Relative tracks preserve their proportions
    // while fitting the printable width, including partially resized tables.
    if (Number.isFinite(size) && size > 0) return `${Math.min(size, 2000)}fr`
    if (typeof value === "string" && /^(?:\d+(?:\.\d+)?)(?:%|pt|cm|mm|in|em|fr)$/.test(value.trim())) return value.trim()
    return "120fr"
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
  const borders = record.borders
  if (borders && typeof borders === "object") {
    const edges = ["top", "right", "bottom", "left"].flatMap(edge => {
      const border = (borders as Record<string, unknown>)[edge]
      if (!border || typeof border !== "object") return []
      const { size, color, style } = border as Record<string, unknown>
      if (size === 0) return [`${edge}: none`]
      if (typeof size !== "number" || !Number.isFinite(size) || size < 0) return []
      const paint = typstWriter.color(color) ?? "#d2d2d2"
      const dash = style === "dashed" || style === "dotted" ? `, dash: "${style}"` : ""
      return [`${edge}: (paint: rgb("${paint}"), thickness: ${Math.min(size, 20) * 0.75}pt${dash})`]
    })
    if (edges.length) args.push(`stroke: (${edges.join(", ")})`)
  }
  return args
}

export function renderTable(node: TElement, ctx: TypstRenderContext): string {
  const record = node as TableNode
  const rows = Array.isArray(record.children) ? record.children : []
  let colCount = 0
  const cellStrings: string[] = []
  const columnCells: string[][] = []
  const occupiedUntil: number[] = []
  let rowIndex = 0
  const rowSizes: string[] = []
  for (const row of rows) {
    const rowRecord = row as Record<string, unknown>
    if (!((rowRecord.type === "tr" || rowRecord.type === "table_row") && Array.isArray(rowRecord.children))) continue
    const height = Number(rowRecord.size)
    rowSizes.push(Number.isFinite(height) && height > 0 ? `${Math.min(height, 2000) * 0.75}pt` : "auto")
    let currentRowCols = 0
    for (const rawCell of rowRecord.children) {
      const cell = rawCell as TElement
      const cellRecord = cell as Record<string, unknown>
      const isHeader = cellRecord.type === "th" || cellRecord.type === "table_header_cell"
      const cellText = tableCellContent(cell, ctx)
      const attributes = cell.attributes as Record<string, unknown> | undefined
      const rawColSpan = Number(cellRecord.colspan ?? cellRecord.colSpan ?? attributes?.colspan)
      const rawRowSpan = Number(cellRecord.rowspan ?? cellRecord.rowSpan ?? attributes?.rowspan)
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
      if (colSpan === 1) (columnCells[columnIndex] ??= []).push(...longestWords(cell))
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
  columns: (${tableColumns(record, Math.max(1, colCount))},),
  rows: (${rowSizes.join(", ")},),
  inset: 7pt,
  ${stroke}
  ${cellStrings.join(",\n  ")}
)`
  const blockId = typeof record.id === "string" ? record.id : ""
  const columnCount = Math.max(1, colCount)
  const check = blockId
    ? `${tableCheck(blockId, Array.from({ length: columnCount }, (_, index) => columnCells[index] ?? []), fixedColumnWidths(record, columnCount))}\n`
    : ""
  const caption = captionText(record.caption, ctx)
  // A referenced table must be a numbered figure even without a caption.
  const label = referenceLabel(node, ctx)
  if (!caption && !label) return `${check}${table}`
  return `${check}#figure(\n  ${table.slice(1).replace(/\n/g, "\n  ")},\n${caption ? `  caption: [${caption}],\n` : ""}  supplement: [Table],\n)${label}`
}
