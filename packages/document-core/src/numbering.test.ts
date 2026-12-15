import { describe, expect, it } from "vitest"
import { formatAuthorDateCitation, formatNumericCitation } from "./citation-format"
import { computeReferenceNumbering, formatHeadingNumber } from "./numbering"

const text = (value: string) => ({ text: value })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const ref = (target: string, form?: "number") => ({ type: "ref", target, ...(form ? { form } : {}), children: [text("")] })
const cite = (keys: string[], extra: Record<string, unknown> = {}) => ({ type: "cite", keys, ...extra, children: [text("")] })
const entry = (key: string, authors: string[], year: number) => ({ key, type: "book", title: `Title ${key}`, authors, year })
const bib = (style: string, ...entries: unknown[]) => ({ id: "bib", type: "bibliography", style, entries, children: [text("")] })

describe("formatHeadingNumber", () => {
  it("follows Typst numbering patterns, including skipped levels", () => {
    expect(formatHeadingNumber("1.1", [2, 0, 1])).toBe("2.0.1")
    expect(formatHeadingNumber("1", [2, 1])).toBe("21")
    expect(formatHeadingNumber("I.1", [4, 2])).toBe("IV.2")
    expect(formatHeadingNumber("I", [3, 0, 1])).toBe("IIINI")
    expect(formatHeadingNumber("a", [2, 0])).toBe("b-")
    expect(formatHeadingNumber("a.1", [27, 1])).toBe("aa.1")
    expect(formatHeadingNumber("1.1", [0, 1])).toBe("1")
    expect(formatHeadingNumber("1.1", [0, 0, 2])).toBe("2")
    expect(formatHeadingNumber("I.1", [0, 3, 1])).toBe("III.1")
  })
})

describe("computeReferenceNumbering", () => {
  it("numbers referenced bare figures and tables but not unreferenced ones", () => {
    const doc = [
      { id: "f1", type: "img", url: "https://x/y.png", children: [text("")] },
      { id: "f2", type: "img", url: "https://x/z.png", children: [text("")] },
      p("p", ref("f2")),
    ]
    const numbering = computeReferenceNumbering(doc)
    expect(numbering.byId.get("f1")).toMatchObject({ provisional: true, label: "Figure 1" })
    expect(numbering.byId.get("f2")).toMatchObject({ provisional: false, label: "Figure 1" })
  })

  it("does not number images without a source", () => {
    const numbering = computeReferenceNumbering([{ id: "f", type: "img", caption: "x", children: [text("")] }])
    expect(numbering.targets).toEqual([])
  })

  it("names unnumbered sections and numbers numbered ones", () => {
    const doc = [{ id: "h", type: "h2", children: [text("Methods")] }, p("p", ref("h"), ref("h", "number"))]
    expect(computeReferenceNumbering(doc).refLabel(ref("h"))).toBe("Section “Methods”")
    const numbered = computeReferenceNumbering(doc, { headingNumbering: "1.1" })
    expect(numbered.refLabel(ref("h"))).toBe("Section 1")
    expect(numbered.refLabel(ref("h", "number"))).toBe("1")
  })

  it("never numbers a heading 0.x when no higher heading comes before it", () => {
    const doc = [
      { id: "a", type: "h2", children: [text("A")] },
      { id: "b", type: "h3", children: [text("B")] },
      { id: "c", type: "h2", children: [text("C")] },
      { id: "d", type: "h1", children: [text("D")] },
      { id: "e", type: "h2", children: [text("E")] },
      { id: "f", type: "h3", children: [text("F")] },
      { id: "g", type: "h1", children: [text("G")] },
      { id: "h", type: "h3", children: [text("H")] },
    ]
    const numbering = computeReferenceNumbering(doc, { headingNumbering: "1.1" })
    expect(doc.map((node) => numbering.headingNumbers.get(node))).toEqual(["1", undefined, "2", "1", "1.1", undefined, "2", undefined])
    expect(numbering.byId.get("a")?.label).toBe("Section 1")
  })

  it("numbers only as many levels as the pattern has parts, and still counts the deeper ones", () => {
    const doc = [
      { id: "a", type: "h1", children: [text("A")] },
      { id: "b", type: "h2", children: [text("B")] },
      { id: "c", type: "h1", children: [text("C")] },
    ]
    expect(doc.map((node) => computeReferenceNumbering(doc, { headingNumbering: "1" }).headingNumbers.get(node))).toEqual(["1", undefined, "2"])
    expect(computeReferenceNumbering(doc, { headingNumbering: "1" }).byId.get("b")?.label).toBe("Section “B”")
  })

  it("records no heading numbers when numbering is off", () => {
    const doc = [{ type: "h1", children: [text("A")] }, { type: "h2", children: [text("B")] }]
    expect(computeReferenceNumbering(doc).headingNumbers.size).toBe(0)
    expect(computeReferenceNumbering(doc, { headingNumbering: "I.1" }).headingNumbers.get(doc[1])).toBe("I.1")
  })

  it("gives refs to equations that fall back, and to missing nodes, ??", () => {
    const doc = [{ id: "e", type: "equation", texExpression: "\\bad", children: [text("")] }, p("p", ref("e"), ref("nope"))]
    const numbering = computeReferenceNumbering(doc, { isEquationConvertible: () => false })
    expect(numbering.refLabel(ref("e"))).toBe("??")
    expect(numbering.refLabel(ref("nope"))).toBe("??")
  })

  it("numbers citations by first citation and sorts group members", () => {
    const doc = [p("p", cite(["b"]), cite(["a", "b"], { locator: "p. 4" })), bib("ieee", entry("a", ["Ann, A"], 2000), entry("b", ["Bob, B"], 2001))]
    const numbering = computeReferenceNumbering(doc)
    expect(numbering.citationOrder).toEqual(["b", "a"])
    expect(numbering.citeLabel(cite(["a", "b"], { locator: "p. 4" }))).toBe("[1, p. 4], [2]")
    expect(numbering.citeLabel(cite(["zzz"]))).toBe("[?]")
  })

  it("keeps the known keys of a group that also cites an unknown one", () => {
    const doc = [p("p", cite(["a", "nokey"])), bib("ieee", entry("a", ["Ann, A"], 2000))]
    const numbering = computeReferenceNumbering(doc)
    expect(numbering.citationOrder).toEqual(["a"])
    expect(numbering.citeLabel(cite(["a", "nokey"]))).toBe("[1] [?]")
  })

  it("numbers ACM citations alphabetically", () => {
    const doc = [p("p", cite(["z"]), cite(["a"])), bib("association-for-computing-machinery", entry("z", ["Zed, Z"], 2000), entry("a", ["Ann, A"], 2001))]
    expect(computeReferenceNumbering(doc).citeLabel(cite(["z"]))).toBe("[2]")
  })

  it("handles hostile nesting without recursing", () => {
    let node: Record<string, unknown> = p("leaf", ref("x"))
    for (let depth = 0; depth < 20000; depth += 1) node = { type: "callout", children: [node] }
    expect(() => computeReferenceNumbering([node])).not.toThrow()
  })
})

describe("theorem numbering", () => {
  const thm = (id: string, kind: unknown, title?: string) => ({ id, type: "theorem", kind, ...(title ? { title } : {}), children: [p(`${id}-p`, text("x"))] })

  it("shares one counter across theorem, lemma, proposition and corollary and counts the rest separately", () => {
    const numbering = computeReferenceNumbering([
      thm("a", "theorem", " Main "), thm("b", "lemma"), thm("c", "definition"), thm("d", "proof"), thm("e", "proposition"), thm("f", "remark"), thm("g", "corollary"),
      thm("h", "example"), thm("i", "definition"), thm("j", "bogus"), p("use", ref("a"), ref("d"), ref("i", "number")),
    ])
    expect(numbering.targets.map((target) => [target.id, target.label, target.numberLabel, target.detail])).toEqual([
      ["a", "Theorem 1", "1", "Main"], ["b", "Lemma 2", "2", ""], ["c", "Definition 1", "1", ""], ["e", "Proposition 3", "3", ""],
      ["f", "Remark 1", "1", ""], ["g", "Corollary 4", "4", ""], ["h", "Example 1", "1", ""], ["i", "Definition 2", "2", ""], ["j", "Theorem 5", "5", ""],
    ])
    expect(numbering.refLabel(ref("a"))).toBe("Theorem 1")
    expect(numbering.refLabel(ref("i", "number"))).toBe("2")
    // A proof is unnumbered: a ref to it is broken.
    expect(numbering.refLabel(ref("d"))).toBe("??")
  })

  it("numbers theorem-like blocks without IDs (they cannot be referenced) and keeps counting", () => {
    const numbering = computeReferenceNumbering([{ type: "theorem", kind: "theorem", children: [p("x", text("x"))] }, thm("b", "theorem")])
    expect(numbering.byId.get("b")?.label).toBe("Theorem 2")
  })
})

describe("citation formats", () => {
  it("collapses runs of three or more", () => {
    expect(formatNumericCitation("vancouver", [1, 2, 3, 5].map((number) => ({ number })))).toBe("(1–3, 5)")
    expect(formatNumericCitation("nature", [1, 2].map((number) => ({ number })))).toBe("1,2")
  })
  it("abbreviates author lists", () => {
    const authors = ["Ng, A", "Bo, B", "Cy, C"]
    expect(formatAuthorDateCitation("apa", [{ entry: { key: "k", type: "book", title: "t", authors, year: 2018 } }])).toBe("(Ng et al., 2018)")
    expect(formatAuthorDateCitation("chicago-author-date", [{ entry: { key: "k", type: "book", title: "t", authors: ["A, X", "B, Y"], year: 2018 }, locator: "p. 2" }])).toBe("(A and B 2018, p. 2)")
  })
})

describe("headings that label a block", () => {
  it("does not number headings inside callouts, or count them", () => {
    const content = [
      { id: "s1", type: "h1", children: [{ text: "Results" }] },
      { id: "call", type: "callout", children: [{ id: "note", type: "h2", children: [{ text: "Note" }] }] },
      { id: "s2", type: "h2", children: [{ text: "Ablation" }] },
    ]
    const numbering = computeReferenceNumbering(content, { headingNumbering: "1.1" })
    const byId = (id: string) => numbering.byId.get(id)
    expect(byId("note")?.label).toBe("Section “Note”")
    expect(byId("s2")?.label).toBe("Section 1.1")
  })
})
