import { guardStart } from "./escape"
import { LatexContext, isRec, type Rec } from "./context"
import { captionLatex, deferredFootnotes, hasCaption } from "./figures"
import { serializeInline } from "./inline"

interface Cell { content: string; align: "l" | "c" | "r"; span: number; header: boolean }

const ROW_TYPES = new Set(["tr", "table_row"])
const HEADER_CELL_TYPES = new Set(["th", "table_header_cell"])
const CELL_TYPES = new Set(["td", "th", "table_cell", "table_header_cell"])

function alignOf(value: unknown): "l" | "c" | "r" {
  return value === "center" ? "c" : value === "right" || value === "end" ? "r" : "l"
}

function spanOf(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : 1
  return Number.isInteger(number) && number >= 1 && number <= 50 ? number : 1
}

function cellOf(ctx: LatexContext, node: Rec, blockId: string | undefined, defer: string[]): Cell {
  const paragraphs = (Array.isArray(node.children) ? node.children : []).filter(isRec)
  const first = paragraphs[0]
  const parts = paragraphs.map((paragraph) => serializeInline(ctx, Array.isArray(paragraph.children) ? paragraph.children : [], { singleLine: true, deferFootnotes: defer, blockId }).trim())
  const attributes = isRec(node.attributes) ? node.attributes : {}
  return {
    // A line break inside a tabular cell is not portable, so paragraphs are joined by a space.
    content: parts.filter(Boolean).join(" "),
    align: alignOf(first?.align ?? node.align),
    span: spanOf(node.colSpan ?? attributes.colSpan),
    header: HEADER_CELL_TYPES.has(String(node.type)),
  }
}

/** `table` as a captioned `table` float with `booktabs` rules: top, below the header rows, bottom. */
export function tableBlock(ctx: LatexContext, node: Rec): string {
  const id = typeof node.id === "string" ? node.id : undefined
  const defer: string[] = []
  const rows: Cell[][] = []
  for (const rowNode of Array.isArray(node.children) ? node.children : []) {
    if (!isRec(rowNode) || !ROW_TYPES.has(String(rowNode.type))) continue
    rows.push((Array.isArray(rowNode.children) ? rowNode.children : []).filter((cell): cell is Rec => isRec(cell) && CELL_TYPES.has(String(cell.type))).map((cell) => cellOf(ctx, cell, id, defer)))
  }
  if (rows.length === 0 || rows.every((row) => row.length === 0)) return ctx.omitted("Table with no rows", id, "latex-table-empty")
  const json = JSON.stringify(node.children ?? [])
  if (json.includes("\"rowSpan\"") && /"rowSpan":\s*([2-9]|\d\d)/.test(json)) ctx.warn("latex-table-rowspan", `Table ${id ?? ""} merges cells across rows, which this export does not reproduce; the merged cell is written once and the cells below it are left empty.`, id, "info")
  if (json.includes("\"borders\"") || json.includes("\"background\"")) ctx.drop("table with custom borders or cell fills")
  ctx.use("booktabs")
  const columns = Math.max(...rows.map((row) => row.reduce((sum, cell) => sum + cell.span, 0)))
  const spec: Array<"l" | "c" | "r"> = Array.from({ length: columns }, () => "l")
  const firstRow = rows[0]!
  let at = 0
  for (const cell of firstRow) {
    if (cell.span === 1) spec[at] = cell.align
    at += cell.span
  }
  let headerRows = 0
  while (headerRows < rows.length && rows[headerRows]!.length > 0 && rows[headerRows]!.every((cell) => cell.header)) headerRows += 1
  const body: string[] = []
  rows.forEach((row, index) => {
    const used = row.reduce((sum, cell) => sum + cell.span, 0)
    const texts = row.map((cell) => {
      const content = guardStart(cell.content)
      return cell.span > 1 ? `\\multicolumn{${cell.span}}{${cell.align}}{${content}}` : content
    })
    for (let missing = used; missing < columns; missing += 1) texts.push("")
    body.push(`${texts.join(" & ")} \\\\`)
    if (headerRows > 0 && index === headerRows - 1 && index < rows.length - 1) body.push("\\midrule")
  })
  const tabular = ["\\begin{tabular}{" + spec.join("") + "}", "\\toprule", ...body, "\\bottomrule", "\\end{tabular}"]
  const referenced = ctx.isReferenced(id)
  if (!hasCaption(node.caption) && !referenced) return ["\\begin{center}", ...tabular, "\\end{center}", ...deferredFootnotes(defer)].join("\n")
  const caption = captionLatex(ctx, node.caption, id, defer)
  return [
    "\\begin{table}[htbp]", "\\centering", `\\caption{${caption}}`, ...(referenced && id ? [`\\label{${ctx.label("tab", id)}}`] : []),
    ...tabular, "\\end{table}", ...deferredFootnotes(defer),
  ].join("\n")
}
