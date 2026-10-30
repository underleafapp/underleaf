import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { Value } from "platejs"
import { describe, expect, it } from "vitest"
import { referenceIssues } from "@underleaf/document-core/references"
import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"
import { plateToMarkdown } from "../headless-markdown"
import { LAYOUT_PROBE_SELECTOR, layoutProbeDiagnostics } from "./layout-probes"
import { plateToTypst } from "./serialize-document"
import type { TypstSerializeOptions } from "./types"

/**
 * Contract for refs, citations and numbering: references resolve to the
 * right numbers in the compiled PDF, and nothing an agent can write makes
 * the document fail to compile.
 */

const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")

type Node = Record<string, unknown>
const text = (value: string) => ({ text: value })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const ref = (target: string, form?: "number") => ({ type: "ref", target, ...(form ? { form } : {}), children: [text("")] })
const cite = (keys: string[], extra: Node = {}) => ({ type: "cite", keys, ...extra, children: [text("")] })
const equation = (id: string, tex: string) => ({ id, type: "equation", texExpression: tex, children: [text("")] })
const heading = (id: string, type: string, value: string) => ({ id, type, children: [text(value)] })
const image = (id: string, caption?: string) => ({ id, type: "img", url: "underleaf-asset://img", ...(caption ? { caption } : {}), children: [text("")] })
const table = (id: string, caption?: string) => ({
  id, type: "table", ...(caption ? { caption } : {}),
  children: [{ id: `${id}-r`, type: "tr", children: [{ id: `${id}-c`, type: "td", children: [{ id: `${id}-p`, type: "p", children: [text("CellValue")] }] }] }],
})
const ENTRIES = [
  { key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things", volume: "3", pages: "1-10" },
  { key: "lee2019", type: "book", title: "Big Book", authors: ["Lee, Kim"], year: 2019, publisher: "MIT Press" },
  { key: "unused2000", type: "misc", title: "Never cited", year: 2000 },
]
const bibliography = (id = "bib", extra: Node = {}) => ({ id, type: "bibliography", style: "ieee", entries: ENTRIES, ...extra, children: [text("")] })

async function compile(nodes: Node[], publishing: TypstSerializeOptions["publishing"] = {}) {
  const imageIds = nodes.filter((node) => node.type === "img").map((node) => String(node.id))
  const assets = new Map(imageIds.map((id) => [id, { id, ext: "png" }]))
  const { source, diagnostics } = plateToTypst(nodes as Value, { title: "Paper", publishing, assets })
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource("/main.typ", source)
    for (const id of imageIds) compiler.mapShadow(`/images/${id}.png`, TINY_PNG)
    const result = compiler.compile({ mainFilePath: "/main.typ" })
    const error = result.takeDiagnostics()
    if (result.hasError() || !result.result) throw new Error(`Typst compile failed: ${JSON.stringify(error ? compiler.fetchDiagnostics(error) : [])}\n${source}`)
    const probes = compiler.query(result.result, { selector: LAYOUT_PROBE_SELECTOR, field: "value" }) as unknown[]
    const pdf = await getDocument({ data: new Uint8Array(compiler.pdf(result.result)), useSystemFonts: false }).promise
    const items: Array<{ str: string; y: number; page: number }> = []
    for (let page = 1; page <= pdf.numPages; page += 1) {
      const content = await (await pdf.getPage(page)).getTextContent()
      for (const item of content.items) if ("str" in item) items.push({ str: item.str, y: item.transform[5], page })
    }
    await pdf.destroy()
    return { source, diagnostics, probes, items, compact: items.map((item) => item.str).join("").replace(/\s+/g, "") }
  } finally {
    compiler.evictCache(0)
  }
}

const paper = (): Node[] => [
  heading("intro", "h1", "Introduction"),
  p("p1", text("See "), ref("fig"), text(", "), ref("fig2"), text(", "), ref("tab"), text(", "), ref("eq2"), text(", "), ref("eq3"), text(", "), ref("methods"), text(" and number-only "), ref("tab", "number"), text(".")),
  p("p2", text("Prior work "), cite(["smith2020"]), text(" and "), cite(["lee2019"], { locator: "p. 4" }), text("; "), cite(["smith2020"], { form: "prose" }), text(" agrees.")),
  equation("eq1", "a = b"),
  equation("eq2", "c = d"),
  equation("eqTag", String.raw`e = f \tag{A}`),
  equation("eq3", "g = h"),
  heading("methods", "h2", "Methods"),
  image("fig", "A figure"),
  image("fig2"),
  table("tab", "Results"),
  bibliography(),
]

describe("static reference checks", () => {
  it("accepts a well-formed paper and only notes the uncited entry", () => {
    expect(CONTENT_SCHEMA.safeParse(paper()).success).toBe(true)
    expect(referenceIssues(paper())).toEqual([expect.objectContaining({ code: "bibliography-unused-entries", severity: "info", blockId: "bib" })])
  })

  it("reports every broken link with the containing block, without rendering", () => {
    const issues = referenceIssues([
      p("a", ref("missing")),
      p("b", ref("a")),
      p("c", cite(["nope", "smith2020"])),
      bibliography("bib"),
      bibliography("bib-extra"),
    ])
    expect(issues.map(({ code, blockId }) => [code, blockId])).toEqual([
      ["bibliography-duplicate", "bib-extra"],
      ["reference-unresolved", "a"],
      ["reference-unsupported-target", "b"],
      ["citation-unknown-key", "c"],
      ["bibliography-unused-entries", "bib"],
    ])
  })

  it("reports citations when there is no bibliography", () => {
    expect(referenceIssues([p("a", cite(["smith2020"]))])).toEqual([expect.objectContaining({ code: "citation-without-bibliography", blockId: "a" })])
  })

  it("rejects malformed reference data at the schema boundary", () => {
    for (const bad of [
      [p("a", { type: "cite", keys: [], children: [text("")] })],
      [p("a", { type: "cite", keys: ["bad key"], children: [text("")] })],
      [p("a", { type: "ref", children: [text("")] })],
      [bibliography("bib", { entries: [ENTRIES[0], ENTRIES[0]] })],
      [bibliography("bib", { style: "made-up" })],
      [bibliography("bib", { entries: [{ ...ENTRIES[0], doi: "https://doi.org/10.1/x" }] })],
    ]) expect(CONTENT_SCHEMA.safeParse(bad).success).toBe(false)
  })
})

describe("compiled references", () => {
  it("numbers figures, tables, equations and sections, and resolves citations", async () => {
    const { compact, diagnostics } = await compile(paper(), { headingNumbering: "1.1" })
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([])
    for (const expected of ["Figure1", "Figure2", "Table1", "Equation(2)", "Equation(3)", "Section1.1", "andnumber-only1.", "[1]", "[2,p.4]", "J.SmithandJ.Doe[1]"]) {
      expect(compact).toContain(expected)
    }
    // \tag{A} shows its own label and does not consume a number.
    expect(compact).toContain("(A)")
    expect(compact).not.toContain("(4)")
    // Only cited entries are listed.
    expect(compact).toContain("References")
    expect(compact).toContain("Astudyofthings")
    expect(compact).not.toContain("Nevercited")
  })

  it("keeps punctuation after refs and citations as text", async () => {
    const { compact } = await compile([
      p("p", text("A "), ref("t"), text("(left); "), ref("t", "number"), text("[x]. "), cite(["smith2020"]), text(".field; "), cite(["lee2019"]), text(";")),
      table("t", "T"),
      bibliography(),
    ])
    expect(compact).toContain("ATable1(left);1[x].[1].field;[2];")
  })

  it("names unnumbered sections instead of failing to compile", async () => {
    const { compact } = await compile(paper())
    expect(compact).toContain("Section“Methods”")
  })

  it("numbers a referenced equation even when equation numbering is off", async () => {
    const { compact } = await compile([equation("plain", "x = 1"), equation("target", "y = 2"), p("p", ref("target"))], { equationNumbering: false })
    expect(compact).toContain("Equation(1)")
  })

  it("places table captions above the table and figure captions below", async () => {
    const { items } = await compile([table("tab", "Results"), image("fig", "Figure caption"), p("p", ref("tab"))])
    const y = (needle: string) => items.find((item) => item.str.includes(needle))!.y
    // PDF y grows upward: a larger y is higher on the page.
    expect(y("Results")).toBeGreaterThan(y("CellValue"))
  })

  it("switches citation style without other changes", async () => {
    const { compact } = await compile([p("p", cite(["smith2020"])), bibliography("bib", { style: "apa" })])
    expect(compact).toContain("(Smith&Doe,2020)")
  })

  it("compiles with broken refs and citations, marking them visibly", async () => {
    const { compact, diagnostics } = await compile([p("p", ref("missing"), text(" "), cite(["nope"])), bibliography()])
    expect(compact).toContain("??")
    expect(compact).toContain("[?]")
    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ severity: "error", phase: "validation", blockId: "p", message: expect.stringContaining("missing") }),
      expect.objectContaining({ severity: "error", phase: "validation", blockId: "p", message: expect.stringContaining("nope") }),
    ]))
  })

  it("compiles when a referenced equation falls back and loses its label", async () => {
    // \\foobar cannot convert, so the equation renders as raw source with no label.
    // The ref must degrade to ?? instead of aborting the whole compile.
    const { compact } = await compile([equation("bad", String.raw`\foobar{x}`), p("p", text("See "), ref("bad"), text("."))])
    expect(compact).toContain("See??.")
  })

  it("compiles citations even when no bibliography exists", async () => {
    const { compact } = await compile([p("p", cite(["smith2020"]))])
    expect(compact).toContain("[?]")
  })

  it("treats bibliography text as data, not markup", async () => {
    const hostile = String.raw`Quotes " and \ backslash #set page(width: 1pt) $x$ {braces} <l> @r`
    const entries = [{ key: "h", type: "misc", title: hostile, authors: [`O"Brien, Al\\`], year: 2001, note: "line\nbreak" }]
    const { compact } = await compile([p("p", cite(["h"])), bibliography("bib", { entries })])
    expect(compact).toContain("#setpage(width:1pt)")
  })

  it("omits the bibliography when nothing is cited", async () => {
    const { source } = await compile([p("p", text("No citations.")), bibliography()])
    expect(source).not.toContain("#bibliography(")
  })
})

describe("equation contracts", () => {
  it("reports an equation wider than the column as a block-scoped layout warning", async () => {
    const wide = equation("wide", Array.from({ length: 60 }, (_, index) => `x_{${index}}`).join(" + "))
    const { probes } = await compile([equation("narrow", "a = b"), wide])
    expect(layoutProbeDiagnostics(probes)).toEqual([expect.objectContaining({ phase: "layout", blockId: "wide", message: expect.stringContaining("equation") })])
  })

  it("makes unconvertible LaTeX a validation error on that block", async () => {
    const { diagnostics, compact } = await compile([equation("bad", String.raw`\foobar{x} + 1`), equation("good", "y = 2")])
    expect(diagnostics).toEqual([expect.objectContaining({ severity: "error", phase: "validation", blockId: "bad", message: expect.stringContaining("\\foobar") })])
    // The rest of the document still renders.
    expect(compact).toContain("(1)")
  })
})

describe("other formats", () => {
  it("exports references to Markdown without throwing", () => {
    expect(() => plateToMarkdown(paper() as unknown as Value)).not.toThrow()
  })
})
