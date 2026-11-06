import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { Value } from "platejs"
import { describe, expect, it } from "vitest"
import { CITATION_STYLES } from "@underleaf/document-core/references"
import { isNumericCitationStyle } from "@underleaf/document-core/citation-format"
import { referenceNumbering } from "../reference-numbering"
import { plateToTypst } from "./serialize-document"
import type { TypstSerializeOptions } from "./types"

/**
 * Parity contract: for every ref and cite in a document, the label the
 * editor computes (document-core numbering) equals the text Typst puts in
 * the PDF. Each node is probed at the end of the document as `Q<i>Q<label>|`.
 */

const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")

type Node = Record<string, unknown>
const text = (value: string) => ({ text: value })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const ref = (target: string, form?: "number") => ({ type: "ref", target, ...(form ? { form } : {}), children: [text("")] })
const cite = (keys: string[], extra: Node = {}) => ({ type: "cite", keys, ...extra, children: [text("")] })
const equation = (id: string, tex: string) => ({ id, type: "equation", texExpression: tex, children: [text("")] })
const heading = (id: string, level: number, value: string) => ({ id, type: `h${level}`, children: [text(value)] })
const image = (id: string, caption?: string) => ({ id, type: "img", url: "underleaf-asset://img", ...(caption ? { caption } : {}), children: [text("")] })
const mermaid = (id: string, caption?: string) => ({ id, type: "mermaid", source: "graph TD; A-->B", ...(caption ? { caption } : {}), children: [text("")] })
const table = (id: string, caption?: string) => ({
  id, type: "table", ...(caption ? { caption } : {}),
  children: [{ id: `${id}-r`, type: "tr", children: [{ id: `${id}-c`, type: "td", children: [{ id: `${id}-p`, type: "p", children: [text("CellValue")] }] }] }],
})
const callout = (id: string, ...children: unknown[]) => ({ id, type: "callout", children })
const theorem = (id: string, kind: string, ...children: unknown[]) => ({ id, type: "theorem", kind, children: children.length ? children : [p(`${id}-p`, text("Statement."))] })
const columns = (id: string, ...cols: unknown[][]) => ({ id, type: "column_group", children: cols.map((children, index) => ({ id: `${id}-c${index}`, type: "column", width: "50%", children })) })

const ENTRIES = [
  { key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things", volume: "3", pages: "1-10" },
  { key: "lee2019", type: "book", title: "Big Book", authors: ["Lee, Kim"], year: 2019, publisher: "MIT Press" },
  { key: "ng2018", type: "article", title: "Three authors", authors: ["Ng, Ann", "Bo, Bea", "Cy, Cal"], year: 2018, venue: "Journal" },
  { key: "zed2017", type: "book", title: "Zed book", authors: ["Zed, Zoe"], year: 2017, publisher: "Press" },
  { key: "yu2016", type: "book", title: "Yu book", authors: ["Yu, Yan"], year: 2016, publisher: "Press" },
  { key: "unused", type: "misc", title: "Never cited", year: 2000 },
]
const bibliography = (style: string) => ({ id: "bib", type: "bibliography", style, entries: ENTRIES, children: [text("")] })

function collect(nodes: unknown, found: Node[] = []): Node[] {
  if (Array.isArray(nodes)) nodes.forEach((node) => collect(node, found))
  else if (nodes && typeof nodes === "object") {
    const node = nodes as Node
    if (node.type === "ref" || node.type === "cite") found.push(node)
    collect(node.children, found)
  }
  return found
}

async function pdfText(source: string, nodes: Node[]): Promise<string> {
  const mapped = nodes.flatMap(function find(node): string[] {
    const own = ["img", "mermaid", "drawing"].includes(String(node.type)) ? [String(node.id)] : []
    return [...own, ...(Array.isArray(node.children) ? (node.children as Node[]).flatMap(find) : [])]
  })
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource("/main.typ", source)
    for (const id of mapped) compiler.mapShadow(`/images/${id}.png`, TINY_PNG)
    const result = compiler.compile({ mainFilePath: "/main.typ" })
    const error = result.takeDiagnostics()
    if (result.hasError() || !result.result) throw new Error(`Typst compile failed: ${JSON.stringify(error ? compiler.fetchDiagnostics(error) : [])}\n${source}`)
    const pdf = await getDocument({ data: new Uint8Array(compiler.pdf(result.result)), useSystemFonts: false }).promise
    let all = ""
    for (let page = 1; page <= pdf.numPages; page += 1) {
      const content = await (await pdf.getPage(page)).getTextContent()
      for (const item of content.items) if ("str" in item) all += item.str
    }
    await pdf.destroy()
    return all.replace(/\s+/g, "")
  } finally {
    compiler.evictCache(0)
  }
}

/** Compile the document with one probe per ref/cite and compare every label. */
async function expectParity(body: Node[], publishing: NonNullable<TypstSerializeOptions["publishing"]> = {}) {
  const probed = collect(body)
  expect(probed.length).toBeGreaterThan(0)
  const probes = probed.map((node, at) => p(`probe-${at}`, text(`Q${at}Q`), structuredClone(node), text("|")))
  const nodes = [...body, ...probes]
  const assets = new Map<string, { id: string; ext: string }>()
  const mark = (list: unknown) => {
    for (const node of Array.isArray(list) ? list as Node[] : []) {
      if (["img", "mermaid", "drawing"].includes(String(node.type))) assets.set(String(node.id), { id: String(node.id), ext: "png" })
      mark(node.children)
    }
  }
  mark(nodes)
  const { source } = plateToTypst(nodes as Value, { title: "Paper", publishing, assets })
  const compact = await pdfText(source, nodes)
  const numbering = referenceNumbering(nodes, publishing)
  const mismatches: string[] = []
  probed.forEach((node, at) => {
    const expected = (node.type === "ref" ? numbering.refLabel(node) : numbering.citeLabel(node)).replace(/\s+/g, "")
    const prose = node.type === "cite" && node.form === "prose"
    if (prose && expected !== "[?]") {
      // Prose forms name the author in CSL's own way; only the number is shared.
      const numberPart = /[[(]?[\d–,:p.]+[\])]?$|\d+$/.exec(expected)?.[0]
      if (isNumericCitationStyle(numbering.citationStyle) && numberPart && !new RegExp(`Q${at}Q[^|]*${numberPart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\|`).test(compact)) mismatches.push(`probe ${at} prose ${expected}`)
      return
    }
    if (!compact.includes(`Q${at}Q${expected}|`)) {
      const actual = new RegExp(`Q${at}Q([^|]*)\\|`).exec(compact)?.[1]
      mismatches.push(`probe ${at} (${JSON.stringify(node)}): editor ${expected} vs PDF ${actual}`)
    }
  })
  expect(mismatches).toEqual([])
  return { numbering, compact }
}

const academic = (): Node[] => [
  heading("s1", 1, "Introduction"),
  p("a1", text("See "), ref("fig-a"), text(", "), ref("fig-b"), text(", "), ref("tab-a"), text(", "), ref("eq-b"), text(", "), ref("s1.1"), text(", "), ref("s2.1.1"), text(".")),
  heading("s1.1", 2, "Background"),
  image("fig-a", "Captioned figure"),
  image("fig-b"),
  heading("s2", 1, "Methods"),
  equation("eq-a", "a = b"),
  equation("eq-b", "c = d"),
  equation("eq-tag", String.raw`e = f \tag{A}`),
  equation("eq-star", String.raw`e = f \tag*{B.2}`),
  heading("s2.1.1", 3, "Deep"),
  p("a2", ref("eq-tag"), ref("eq-star"), ref("eq-a", "number"), ref("fig-b", "number"), ref("s2", "number")),
  table("tab-a", "Results"),
  table("tab-b"),
  p("a3", ref("tab-b"), ref("tab-a", "number")),
  callout("co", p("co-p", text("In callout "), ref("fig-n")), image("fig-n"), equation("eq-n", "g = h"), table("tab-n", "Nested")),
  columns("cols", [heading("s-col", 2, "In column"), mermaid("mer", "Diagram"), p("c-p", ref("mer"), ref("eq-n"), ref("tab-n"), ref("s-col"))], [image("fig-c", "Second column")]),
  heading("s3", 1, "Skips"),
  heading("s3.3", 3, "Skipped level"),
  heading("s3.4", 4, "Deeper"),
  heading("s4", 1, "Last"),
  p("a4", ref("s3.3"), ref("s3.4"), ref("s4"), ref("fig-c"), ref("missing"), ref("a1"), ref("bad-eq")),
  equation("bad-eq", String.raw`\foobar{x} + 1`),
  equation("eq-last", "z = 1"),
  p("a5", ref("eq-last")),
]

describe("reference numbering matches the compiled PDF", () => {
  for (const headingNumbering of [undefined, "1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"] as const) {
    for (const equationNumbering of [undefined, false] as const) {
      it(`headings ${headingNumbering ?? "off"}, equations ${equationNumbering === false ? "off" : "on"}`, async () => {
        await expectParity(academic(), { ...(headingNumbering ? { headingNumbering } : {}), ...(equationNumbering === false ? { equationNumbering } : {}) })
      }, 30_000)
    }
  }

  for (const headingNumbering of ["1", "1.1", "1.1.1", "I.1", "a.1"] as const) {
    it(`numbers an h2 with no h1 above it from 1, not 0.1 (${headingNumbering})`, async () => {
      const body: Node[] = [
        heading("o1", 2, "Orphan"),
        heading("o1.1", 3, "Child"),
        heading("o2", 2, "Second"),
        heading("t1", 1, "Top"),
        heading("t1.1", 2, "Under top"),
        p("use", ref("o1"), ref("o1.1"), ref("o2"), ref("t1"), ref("t1.1"), ref("o1.1", "number")),
      ]
      const { numbering, compact } = await expectParity(body, { headingNumbering })
      expect(numbering.refLabel(ref("o1"))).not.toMatch(/^Section 0/)
      if (headingNumbering === "1.1") {
        expect(numbering.targets.map((target) => target.numberLabel)).toEqual(["1", "1.1", "2", "1", "1.1"])
        expect(compact).toContain("1Orphan")
        expect(compact).not.toContain("0.1")
      }
    }, 30_000)
  }

  it("numbers theorem-like blocks amsthm style, in callouts and columns too, and refuses proofs", async () => {
    const body: Node[] = [
      heading("s1", 1, "Results"),
      theorem("thm-a", "theorem"),
      theorem("lem-a", "lemma"),
      theorem("def-a", "definition"),
      theorem("prf-a", "proof"),
      theorem("rem-a", "remark"),
      callout("co", theorem("cor-a", "corollary"), theorem("ex-a", "example")),
      columns("cols", [theorem("prop-a", "proposition", p("pp", text("In a column. "), ref("def-b")))], [theorem("def-b", "definition")]),
      theorem("ex-b", "example"),
      p("use", ref("thm-a"), ref("lem-a"), ref("def-a"), ref("rem-a"), ref("cor-a"), ref("ex-a"), ref("prop-a"), ref("def-b"), ref("ex-b"), ref("lem-a", "number"), ref("def-b", "number"), ref("prf-a"), ref("s1")),
    ]
    for (const headingNumbering of [undefined, "1.1"] as const) {
      const { numbering } = await expectParity(body, headingNumbering ? { headingNumbering } : {})
      expect(numbering.targets.filter((target) => target.kind === "theorem").map((target) => [target.id, target.label])).toEqual([
        ["thm-a", "Theorem 1"], ["lem-a", "Lemma 2"], ["def-a", "Definition 1"], ["rem-a", "Remark 1"], ["cor-a", "Corollary 3"],
        ["ex-a", "Example 1"], ["prop-a", "Proposition 4"], ["def-b", "Definition 2"], ["ex-b", "Example 2"],
      ])
      expect(numbering.refLabel(ref("prf-a"))).toBe("??")
    }
  }, 30_000)

  it("keeps the tag quirk: with numbering off a tag still advances the counter", async () => {
    const { numbering } = await expectParity([equation("t", String.raw`x \tag{T}`), equation("u", "y = 1"), equation("v", "z = 2"), p("p", ref("u"), ref("v"), ref("t"))], { equationNumbering: false })
    expect(numbering.byId.get("u")?.label).toBe("Equation (2)")
  })

  it("lists unreferenced figures with the number they would get", () => {
    const numbering = referenceNumbering([image("a", "Cap"), image("b"), image("c", "Cap2"), p("p", text("x"))], {})
    expect(numbering.targets.map((target) => [target.id, target.label, target.provisional])).toEqual([["a", "Figure 1", false], ["b", "Figure 2", true], ["c", "Figure 2", false]])
  })

  for (const style of CITATION_STYLES) {
    it(`citations in ${style}`, async () => {
      await expectParity([
        p("c1", text("First "), cite(["lee2019"]), text(" then "), cite(["smith2020"], { locator: "p. 4" }), text(". ")),
        p("c2", text("Group "), cite(["ng2018", "smith2020", "lee2019"]), text(" ok "), cite(["smith2020", "zed2017", "yu2016", "ng2018"]), text(". ")),
        p("c3", text("Again "), cite(["smith2020"]), text("; "), cite(["lee2019", "ng2018"], { locator: "ch. 2" }), text(". ")),
        p("c4", text("Prose "), cite(["smith2020"], { form: "prose" }), text(" and "), cite(["ng2018"], { form: "prose", locator: "p. 9" }), text(". ")),
        p("c5", text("Broken "), cite(["nope"]), text(". ")),
        bibliography(style),
      ])
    }, 30_000)
  }

  it("shows [?] for citations without a bibliography", async () => {
    const { numbering } = await expectParity([p("c", cite(["smith2020"]))])
    expect(numbering.citeLabel(cite(["smith2020"]))).toBe("[?]")
  })
})
