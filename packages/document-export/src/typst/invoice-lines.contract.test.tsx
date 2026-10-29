import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import { renderToStaticMarkup } from "react-dom/server"
import type { Value } from "platejs"
import {
  INVOICE_LINES_EXAMPLE,
  INVOICE_LINES_LIMITS,
  INVOICE_LINES_NODE_DATA_SCHEMA,
  computeInvoiceTotals,
  formatInvoiceMoney,
} from "@underleaf/document-core/invoice-lines"
import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"
import { InvoiceLinesTable } from "../invoice-lines-table"
import { markdownToPlateValue, plateToMarkdown } from "../headless-markdown"
import { LAYOUT_PROBE_SELECTOR, layoutProbeDiagnostics } from "./layout-probes"
import { plateToTypst } from "./serialize-document"
import type { TypstSerializeOptions } from "./types"

/**
 * The invoice_lines layout contract. Props inside the schema's limits must
 * compile cleanly, keep the summary on one page, and render byte-identically.
 */

const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")
const MAIN = "/main.typ"

function invoiceNode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...structuredClone(INVOICE_LINES_EXAMPLE), id: "invoice", ...overrides }
}

function compile(nodes: Record<string, unknown>[], publishing: TypstSerializeOptions["publishing"] = {}) {
  const { source, diagnostics } = plateToTypst(nodes as Value, { title: "Invoice", publishing })
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource(MAIN, source)
    const result = compiler.compile({ mainFilePath: MAIN })
    const compileError = result.takeDiagnostics()
    const errors = compileError ? compiler.fetchDiagnostics(compileError) : []
    if (result.hasError() || !result.result) throw new Error(`Typst compile failed: ${JSON.stringify(errors)}`)
    const document = result.result
    const probes = compiler.query(document, { selector: LAYOUT_PROBE_SELECTOR, field: "value" }) as Array<{ block: string; marker: string; page: number }>
    const pdf = compiler.pdf(document, { creationTimestamp: 0 })
    return { source, diagnostics, probes, pageCount: document.numOfPages, pdf: Buffer.from(pdf) }
  } finally {
    compiler.evictCache(0)
  }
}

function overflows(probes: Array<{ marker: string }>): string[] {
  return [...new Set(probes.map((probe) => probe.marker).filter((marker) => marker.startsWith("overflow:")))]
}

/** Line items whose start and end probes landed on different pages. */
function splitRows(probes: Array<{ marker: string; page: number }>): string[] {
  const starts = new Map(probes.filter((probe) => probe.marker.startsWith("row:") && probe.marker.endsWith(":start")).map((probe) => [probe.marker.slice(0, -6), probe.page]))
  expect(starts.size).toBeGreaterThan(0)
  return probes.filter((probe) => probe.marker.startsWith("row:") && probe.marker.endsWith(":end") && starts.get(probe.marker.slice(0, -4)) !== probe.page).map((probe) => probe.marker)
}

function summaryPages(probes: Array<{ marker: string; page: number }>) {
  return {
    start: probes.find((probe) => probe.marker === "summary:start")?.page,
    end: probes.find((probe) => probe.marker === "summary:end")?.page,
  }
}

const longest = "x".repeat(INVOICE_LINES_LIMITS.maxDescriptionLength)
const longWords = Array.from({ length: 20 }, () => "Consulting").join(" ").slice(0, INVOICE_LINES_LIMITS.maxDescriptionLength)
const boundaryItems = Array.from({ length: INVOICE_LINES_LIMITS.maxItems }, (_, index) => ({
  description: index % 2 === 0 ? longest : longWords,
  quantity: INVOICE_LINES_LIMITS.maxQuantity,
  unitPrice: INVOICE_LINES_LIMITS.maxUnitPrice,
}))

describe("invoice_lines schema", () => {
  it("accepts the published example inside a V2 document", () => {
    expect(CONTENT_SCHEMA.safeParse([invoiceNode()]).success).toBe(true)
  })

  it.each([
    ["no items", { items: [] }],
    ["too many items", { items: Array.from({ length: INVOICE_LINES_LIMITS.maxItems + 1 }, () => ({ description: "A", quantity: 1, unitPrice: 1 })) }],
    ["sub-cent prices", { items: [{ description: "A", quantity: 1, unitPrice: 1.005 }] }],
    ["unknown item keys", { items: [{ description: "A", quantity: 1, unitPrice: 1, amount: 1 }] }],
    ["an unsupported currency", { currency: "BTC" }],
    ["an overlong description", { items: [{ description: `${longest}x`, quantity: 1, unitPrice: 1 }] }],
    ["a discount above the subtotal", { discount: 100_000 }],
    ["zero quantity", { items: [{ description: "A", quantity: 0, unitPrice: 1 }] }],
  ])("rejects %s", (_label, overrides) => {
    expect(INVOICE_LINES_NODE_DATA_SCHEMA.safeParse(invoiceNode(overrides)).success).toBe(false)
    expect(CONTENT_SCHEMA.safeParse([invoiceNode(overrides)]).success).toBe(false)
  })
})

describe("invoice_lines totals", () => {
  it("computes in minor units with half-up rounding", () => {
    const totals = computeInvoiceTotals({ items: [{ description: "A", quantity: 0.333, unitPrice: 100 }, { description: "B", quantity: 3, unitPrice: 0.1 }], taxRate: 7.25, discount: 1.3 })
    expect(totals).toMatchObject({ subtotalMinor: 3360, discountMinor: 130, taxMinor: 234, totalMinor: 3464 })
  })

  it("formats money without depending on the host locale", () => {
    expect(formatInvoiceMoney(123456789, "INR")).toBe("₹1,234,567.89")
    expect(formatInvoiceMoney(-5, "EUR")).toBe("-€0.05")
  })
})

describe("invoice_lines layout contract", () => {
  it("renders the example with the expected totals and no diagnostics", () => {
    const result = compile([invoiceNode()])
    expect(result.diagnostics).toEqual([])
    expect(result.pageCount).toBe(1)
    expect(result.source).toContain("\\$1,440.00")
    expect(result.source).toContain("Tax (8.5%)")
    expect(result.source).toContain("\\$1,562.40")
    expect(summaryPages(result.probes)).toEqual({ start: 1, end: 1 })
    expect(overflows(result.probes)).toEqual([])
  })

  it("reports overflow when a column cannot fit its content", () => {
    // A 3cm-wide column cannot hold the line table; the probe must say so.
    const narrow = { id: "narrow", type: "column_group", children: [
      { id: "c1", type: "column", width: "20%", children: [invoiceNode()] },
      { id: "c2", type: "column", width: "80%", children: [{ id: "p", type: "p", children: [{ text: "" }] }] },
    ] }
    const { probes } = compile([narrow])
    expect(overflows(probes)).toContain("overflow:description")
    expect(layoutProbeDiagnostics(probes)).toEqual(expect.arrayContaining([expect.objectContaining({ phase: "layout", blockId: "invoice" })]))
  })

  it.each([
    ["A4 normal", {}],
    ["US letter compact", { paperSize: "us-letter", margin: "compact" }],
    ["A5 wide", { paperSize: "a5", margin: "wide" }],
  ] as const)("fits without overflow or split rows at the schema limits (%s)", (_label, publishing) => {
    const result = compile([invoiceNode({ items: boundaryItems, taxRate: 99.999, discount: 1 })], publishing)
    expect(result.diagnostics).toEqual([])
    expect(overflows(result.probes)).toEqual([])
    expect(splitRows(result.probes)).toEqual([])
    expect(result.pageCount).toBeGreaterThan(1)
    // Unbreakable rows must still pack: a regression once put one item per page.
    expect(result.pageCount).toBeLessThan(INVOICE_LINES_LIMITS.maxItems)
    const { start, end } = summaryPages(result.probes)
    expect(start).toBeDefined()
    expect(start).toBe(end)
  })

  it("keeps the summary and each line item together across page boundaries", () => {
    // Push the block so the summary would straddle pages for some padding.
    const pages = new Set<string>()
    for (let padding = 0; padding < 40; padding += 1) {
      const filler = Array.from({ length: padding }, (_, index) => ({ id: `p${index}`, type: "p", children: [{ text: "Filler paragraph." }] }))
      const { probes } = compile([...filler, invoiceNode({ items: boundaryItems.slice(0, 12) })])
      const { start, end } = summaryPages(probes)
      expect(start).toBe(end)
      expect(splitRows(probes)).toEqual([])
      pages.add(String(start))
    }
    expect(pages.size).toBeGreaterThan(1)
  })

  it("treats Typst syntax in props as text", () => {
    const hostile = "#set page(width: 1pt) *bold* _x_ $x$ [a] <l> @r `c` // c\n= heading"
    const result = compile([invoiceNode({ title: hostile, items: [{ description: hostile, quantity: 1, unitPrice: 1 }] })])
    expect(result.diagnostics).toEqual([])
    expect(result.pageCount).toBe(1)
  })

  it("produces byte-identical PDFs for identical props", () => {
    const first = compile([invoiceNode({ items: boundaryItems.slice(0, 5) })])
    const second = compile([invoiceNode({ items: boundaryItems.slice(0, 5) })])
    expect(first.pdf.equals(second.pdf)).toBe(true)
  })

  it("renders invalid stored data as a visible fallback with a block diagnostic", () => {
    const { source, diagnostics } = plateToTypst([invoiceNode({ currency: "BTC" })] as unknown as Value)
    expect(source).toContain("Invalid invoice lines")
    expect(diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error", blockId: "invoice", message: expect.stringContaining("currency") })]))
  })
})

describe("invoice_lines cross-format parity", () => {
  it("shows the same totals in HTML as in Typst", () => {
    const html = renderToStaticMarkup(<InvoiceLinesTable element={invoiceNode()} />)
    expect(html).toContain("$1,440.00")
    expect(html).toContain("$122.40")
    expect(html).toContain("$1,562.40")
  })

  it("round-trips through Markdown without losing data", () => {
    const node = invoiceNode({ title: "March", discount: 10, taxLabel: "GST" })
    const value = markdownToPlateValue(plateToMarkdown([node] as unknown as Value))
    expect(value).toEqual([expect.objectContaining({ type: "invoice_lines", title: "March", discount: 10, taxLabel: "GST", items: node.items })])
  })
})
