import type { TElement } from "platejs"
import {
  INVOICE_LINES_NODE_DATA_SCHEMA,
  computeInvoiceTotals,
  formatInvoiceMoney,
  formatInvoiceQuantity,
  invoiceSummaryRows,
} from "@underleaf/document-core/invoice-lines"
import { layoutProbeHelpers } from "./layout-probes"
import { visibleFallback } from "./render-common"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

const LONG_TOKEN = /\S{21,}/g

/** Typst never breaks inside a word, so long tokens get zero-width break points. */
function breakable(value: string): string {
  return value.replace(LONG_TOKEN, (token) => Array.from(token).map((char, index) => index > 0 && index % 3 === 0 ? `\u200B${char}` : char).join(""))
}

/** Narrower than this, wrapped descriptions become unreadable one-word columns. */
const MIN_DESCRIPTION_WIDTH = "90pt"
/** Below this container width the four-column table cannot fit; rows stack instead. */
const STACKED_BELOW_WIDTH = "390pt"

const RULE = `0.6pt + rgb("#374151")`
const ROW_RULE = `0.3pt + luma(220)`

/**
 * The line table may break across pages and repeats its header row; the
 * summary never splits from itself. Narrow containers get a stacked layout.
 * Layout is decided here from the available width, never by props.
 */
export function renderInvoiceLines(node: TElement, ctx: TypstRenderContext): string {
  const parsed = INVOICE_LINES_NODE_DATA_SCHEMA.safeParse(node)
  const blockId = typeof node.id === "string" ? node.id : undefined
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue.path.length ? ` at ${issue.path.join(".")}` : ""
    ctx.diagnostics.push({ severity: "error", phase: "validation", blockId, message: `Invalid invoice lines${where}: ${issue.message}` })
    return visibleFallback(node, ctx, "Invalid invoice lines")
  }
  const data = parsed.data
  const totals = computeInvoiceTotals(data)
  const cell = (value: string) => `[${typstWriter.text(value)}]`
  const fit = (column: string, value: string) => `[#ul-fit("${column}")[${typstWriter.text(value)}]]`
  const bold = (value: string) => `[#text(weight: "bold")${typstWriter.label(value)}]`

  // Start/end probes around each item let the render report a line item split across pages.
  const description = (index: number, body: string) => `[#ul-probe("row:${index}:start")#ul-min-width("description")[${body}]#ul-probe("row:${index}:end")]`
  const wideRows = totals.lines.flatMap((line, index) => [
    `      ${description(index, typstWriter.text(breakable(line.description)))}, ${fit("quantity", formatInvoiceQuantity(line.quantity))}, ${fit("unitPrice", formatInvoiceMoney(line.unitPriceMinor, data.currency))}, ${fit("amount", formatInvoiceMoney(line.amountMinor, data.currency))},`,
    `      table.hline(stroke: ${ROW_RULE}),`,
  ])
  const stackedRows = totals.lines.flatMap((line, index) => [
    `      ${description(index, `${typstWriter.text(breakable(line.description))} \\ #text(size: 0.85em, fill: luma(100))[${typstWriter.text(`${formatInvoiceQuantity(line.quantity)} × ${formatInvoiceMoney(line.unitPriceMinor, data.currency)}`)}]`)}, table.cell(align: bottom + right, ${fit("amount", formatInvoiceMoney(line.amountMinor, data.currency))}),`,
    `      table.hline(stroke: ${ROW_RULE}),`,
  ])
  const summary = invoiceSummaryRows(data, totals).map((row) => row.emphasis
    ? `      grid.hline(stroke: ${RULE}),\n      ${bold(row.label)}, ${bold(row.value)},`
    : `      ${cell(row.label)}, ${fit("summary", row.value)},`)

  const lines = [
    `#block(width: 100%)[`,
    ...layoutProbeHelpers(blockId, MIN_DESCRIPTION_WIDTH),
    `  #set table.cell(breakable: false)`,
    ...(data.title ? [`  #text(size: 11pt, weight: "bold")${typstWriter.label(data.title)}`, `  #v(0.15cm)`] : []),
    `  #layout(size => if size.width >= ${STACKED_BELOW_WIDTH} {`,
    `    table(`,
    `      columns: (1fr, auto, auto, auto),`,
    `      align: (left, right, right, right),`,
    `      stroke: none,`,
    `      inset: (x: 5pt, y: 4.5pt),`,
    `      table.hline(stroke: ${RULE}),`,
    `      table.header(${bold("Description")}, ${bold("Qty")}, ${bold("Unit price")}, ${bold("Amount")}),`,
    `      table.hline(stroke: ${RULE}),`,
    ...wideRows,
    `    )`,
    `  } else {`,
    `    table(`,
    `      columns: (1fr, auto),`,
    `      align: (left, right),`,
    `      stroke: none,`,
    `      inset: (x: 5pt, y: 4.5pt),`,
    `      table.hline(stroke: ${RULE}),`,
    `      table.header(${bold("Item")}, ${bold("Amount")}),`,
    `      table.hline(stroke: ${RULE}),`,
    ...stackedRows,
    `    )`,
    `  })`,
    `  #block(width: 100%, breakable: false)[`,
    `    #ul-probe("summary:start")`,
    `    #align(right)[#grid(`,
    `      columns: (auto, auto),`,
    `      align: (right, right),`,
    `      column-gutter: 18pt,`,
    `      inset: (y: 3pt),`,
    ...summary,
    `    )]`,
    `    #ul-probe("summary:end")`,
    `  ]`,
    `]`,
  ]
  return lines.join("\n")
}
