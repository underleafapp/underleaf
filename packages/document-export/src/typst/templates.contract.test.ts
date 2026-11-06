import { describe, expect, it } from "vitest"
import { PUBLISHING_TEMPLATES } from "@underleaf/document-core/publishing-templates"
import { CONTENT_SCHEMA, PUBLISHING_SCHEMA } from "@underleaf/document-core/schema"
import { checkDocument } from "../document-check"
import { referenceNumbering } from "../reference-numbering"
import {
  bibliography, cite, codeBlock, compileDocument, equation, heading, image, p, ref, table, text, theorem, type CompiledDocument, type Node,
} from "./contract-harness.test-data"
import type { TypstSerializeOptions } from "./types"

/**
 * Every academic block on every template. Two columns is the narrow-width
 * stress case, so it also runs the deliberately wide content.
 */

const FRONT_MATTER = {
  title: "Compact Things in Narrow Columns",
  authors: [{ name: "Ada Lovelace", affiliations: [0] }, { name: "Alan Turing", affiliations: [1], corresponding: true, email: "alan@example.org" }],
  affiliations: ["University of Analytical Engines", "Institute of Computing"],
  abstract: "We study how compact things behave when they are set in narrow columns, and show that the abstract of a two column paper must still span the full text width of the first page. ".repeat(3),
  keywords: ["compact", "columns"],
}

const filler = (id: string) => p(id, text("Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ".repeat(6)))

const WIDE = Array.from({ length: 40 }, (_, at) => `x_{${at}}`).join(" + ")

const normalBody = (): Node[] => [
  heading("s1", 1, "Introduction"),
  p("intro", text("As shown by "), cite(["smith2020"]), text(" and "), cite(["lee2019"], { locator: "p. 4" }), text(", see "), ref("fig"), text(", "), ref("tab"), text(", "), ref("eq2"), text(", "), ref("lem"), text(", "), ref("def"), text(" and "), ref("s2"), text(".")),
  filler("f1"), filler("f2"),
  heading("s2", 2, "Method"),
  equation("eq1", "a = b"),
  equation("eq2", String.raw`\int_0^1 x^2 \, dx = \frac{1}{3}`),
  image("fig", "A figure"),
  table("tab", "Results"),
  theorem("thm", "theorem", [p("thm-p", text("Every bounded monotone sequence converges."))], { title: "Monotone" }),
  theorem("lem", "lemma", [p("lem-p", text("A lemma, see "), ref("thm"), text("."))]),
  theorem("def", "definition", [p("def-p", text("A definition."))]),
  theorem("prf", "proof", [p("prf-p", text("Trivial."))]),
  filler("f3"), filler("f4"),
  heading("s3", 1, "Conclusion"),
  filler("f5"),
  bibliography(),
]

async function parity(body: Node[], publishing: NonNullable<TypstSerializeOptions["publishing"]>) {
  const refs: Node[] = []
  const collect = (nodes: unknown) => {
    if (Array.isArray(nodes)) nodes.forEach(collect)
    else if (nodes && typeof nodes === "object") {
      const node = nodes as Node
      if (node.type === "ref" || node.type === "cite") refs.push(node)
      collect(node.children)
    }
  }
  collect(body)
  const probes = refs.map((node, at) => p(`probe-${at}`, text(`Q${at}Q`), structuredClone(node), text("|")))
  const nodes = [...body, ...probes]
  const result = await compileDocument(nodes, publishing)
  const numbering = referenceNumbering(nodes, publishing)
  const mismatches: string[] = []
  refs.forEach((node, at) => {
    const expected = (node.type === "ref" ? numbering.refLabel(node) : numbering.citeLabel(node)).replace(/\s+/g, "")
    if (!result.compact.includes(`Q${at}Q${expected}|`)) mismatches.push(`${at}: ${expected} vs ${new RegExp(`Q${at}Q([^|]*)\\|`).exec(result.compact)?.[1]}`)
  })
  expect(mismatches).toEqual([])
  return result
}

const summary = (result: CompiledDocument) => result.diagnostics.filter((d) => d.severity !== "info")
const half = (result: CompiledDocument) => result.pages[0]!.width / 2

for (const template of PUBLISHING_TEMPLATES) {
  // `null` asks setPublishing to remove a setting; stored publishing never holds it.
  const stored = Object.fromEntries(Object.entries(template.publishing).filter(([, value]) => value !== null))
  const publishing = { ...stored, frontMatter: FRONT_MATTER } as NonNullable<TypstSerializeOptions["publishing"]>

  describe(`template ${template.id}`, () => {
    it("is valid publishing data and a clean document", () => {
      expect(PUBLISHING_SCHEMA.safeParse(publishing).success).toBe(true)
      expect(CONTENT_SCHEMA.safeParse(normalBody()).success).toBe(true)
      expect(checkDocument(normalBody(), publishing).filter((d) => d.severity !== "info")).toEqual([])
    })

    it("compiles every academic block without errors, layout warnings or numbering drift", async () => {
      const result = await parity(normalBody(), publishing)
      expect(summary(result)).toEqual([])
      expect(result.layout).toEqual([])
      for (const expected of ["CompactThingsinNarrowColumns", "AdaLovelace1", "AlanTuring2,*", "Abstract.", "Keywords:compact,columns", "1Introduction", "Theorem1(Monotone).", "Lemma2.", "Definition1.", "Proof.Trivial.∎", "Table1", "Figure1"]) {
        if (publishing.headingNumbering === undefined && expected === "1Introduction") continue
        expect(result.compact, expected).toContain(expected)
      }
      expect(result.compact).toContain("References")
    }, 30_000)

    it("lays out the front matter and body for its column count", async () => {
      const result = await compileDocument(normalBody(), publishing)
      const first = result.items.filter((item) => item.page === 1)
      const title = first.find((item) => item.str.includes("Compact Things"))!
      expect(Math.abs(title.x + title.width / 2 - half(result))).toBeLessThan(25)
      const abstractLine = Math.max(...first.filter((item) => /we study|abstract|columns, and show|of a two column|first page/i.test(item.str)).map((item) => item.width))
      const body = first.filter((item) => item.str.startsWith("Lorem") || item.str.includes("consectetur"))
      const bodyWidth = Math.max(...body.map((item) => item.width))
      if (template.publishing.columns === 2) {
        // Front matter spans both columns; body text stays inside one.
        expect(abstractLine).toBeGreaterThan(bodyWidth * 1.5)
        expect(first.some((item) => item.x + item.width < half(result) && item.str.includes("Lorem"))).toBe(true)
        expect(first.some((item) => item.x > half(result) && item.str.includes("Lorem"))).toBe(true)
      } else {
        expect(first.every((item) => item.x < half(result) || !item.str.includes("Lorem"))).toBe(true)
        expect(abstractLine).toBeGreaterThan(bodyWidth * 0.5)
      }
    }, 30_000)

    it("reports deliberately wide display math on its block and only there", async () => {
      const body = normalBody()
      body.splice(6, 0, equation("wide", WIDE))
      const result = await compileDocument(body, publishing)
      expect(result.layout.map((d) => d.blockId)).toEqual(["wide"])
    }, 30_000)

    it("reports tables, code and images that do not fit their column, and leaves ordinary ones alone", async () => {
      const unbreakable = "Supercalifragilisticexpialidocious".repeat(3)
      const body = normalBody()
      body.splice(8, 0,
        table("wide-table", "Wide", unbreakable),
        table("fixed-table", "Fixed", "ok", { colSizes: ["1000pt"] }),
        codeBlock("wide-code", `const line = "${"x".repeat(220)}"`),
        codeBlock("ok-code", "const a = 1", "const b = 2"),
        image("wide-image", "Too wide", { width: 1200 }),
        image("ok-image", "Fits", { width: 100 }),
      )
      const result = await compileDocument(body, publishing)
      expect(summary(result)).toEqual([])
      expect(result.layout.map((d) => [d.blockId, /"(table|code|image)"/.exec(d.message)?.[1]]).sort()).toEqual([
        ["fixed-table", "table"], ["wide-code", "code"], ["wide-image", "image"], ["wide-table", "table"],
      ])
    }, 30_000)

    it("fits an 80-column code line only where the column is that wide, and says what to do otherwise", async () => {
      const result = await compileDocument([codeBlock("c80", `${"a".repeat(78)}`)], publishing)
      if (template.id === "article") expect(result.layout).toEqual([])
      else expect(result.layout.map((d) => [d.blockId, d.message])).toEqual([["c80", expect.stringContaining("shorten the longest lines")]])
    }, 30_000)

    it("does not flag a table of ordinary prose cells", async () => {
      const prose = "This is a realistic cell with ordinary prose that wraps nicely across several lines."
      const result = await compileDocument([table("prose-table", "Prose", prose)], publishing)
      expect(result.layout).toEqual([])
    }, 30_000)

    if (template.id === "thesis") {
      it("starts every chapter on a new page", async () => {
        const result = await compileDocument(normalBody(), publishing)
        const pageOf = (label: string) => result.items.find((item) => item.str.includes(label))!.page
        expect(pageOf("Conclusion")).toBeGreaterThan(pageOf("Method"))
        const conclusion = result.items.find((item) => item.str.includes("Conclusion"))!
        expect(Math.max(...result.items.filter((item) => item.page === conclusion.page).map((item) => item.y))).toBeCloseTo(conclusion.y, -1)
      }, 30_000)
    }
  })
}
