import { describe, expect, it } from "vitest"
import { computeReferenceNumbering } from "@underleaf/document-core/numbering"
import { pageNumberLabel } from "./print-css"
import { TOC_DEFAULT_TITLE, tocDepth, tocEntries, tocMaxLevel, tocStyle, tocTitle, tocVisible } from "./toc"

const text = (value: string) => ({ text: value })
const node = (id: string, type: string, ...children: unknown[]) => ({ id, type, children: children.length ? children : [text("")] })
const heading = (id: string, level: number, title: string) => node(id, `h${level}`, text(title))
const cell = (id: string, ...children: unknown[]) => node(id, "td", ...children)
const table = (id: string, ...cells: unknown[]) => node(id, "table", node(`${id}-row`, "tr", ...cells))

describe("tocEntries", () => {
  it("lists headings in document order with the top-level block that holds each", () => {
    const content = [
      node("toc", "toc"),
      heading("a", 1, "Introduction"),
      node("cols", "column_group", node("col", "column", heading("b", 2, "Inside a column"))),
      heading("empty", 2, "   "),
      heading("c", 3, "Details"),
    ]
    expect(tocEntries(content, undefined)).toEqual([
      { id: "a", blockId: "a", level: 1, number: undefined, title: "Introduction" },
      { id: "b", blockId: "cols", level: 2, number: undefined, title: "Inside a column" },
      { id: "c", blockId: "c", level: 3, number: undefined, title: "Details" },
    ])
  })

  it("leaves out headings inside tables, which are not numbered either", () => {
    const content = [heading("a", 1, "One"), table("t", cell("c1", heading("in-table", 1, "Cell heading"))), heading("b", 1, "Two")]
    const numbering = computeReferenceNumbering(content, { headingNumbering: "1.1" })
    const entries = tocEntries(content, numbering)
    expect(entries.map((entry) => [entry.id, entry.number])).toEqual([["a", "1"], ["b", "2"]])
    expect(numbering.headingNumbers.get((content[1] as { children: { children: { children: object[] }[] }[] }).children[0]!.children[0]!.children[0]!)).toBeUndefined()
  })

  it("adds the reference list when it prints a title of its own", () => {
    const bibliography = { id: "bib", type: "bibliography", style: "ieee", entries: [{ key: "k", type: "book", title: "T", authors: ["A"], year: 2020 }], children: [text("")] }
    const content = [heading("a", 1, "One"), node("p", "p", text("See "), { type: "cite", keys: ["k"], children: [text("")] }), bibliography]
    const entries = tocEntries(content, computeReferenceNumbering(content))
    expect(entries.map((entry) => entry.title)).toEqual(["One", "References"])
  })

  it("indents from the shallowest level present", () => {
    const entries = tocEntries([heading("a", 2, "A"), heading("b", 3, "B")], undefined)
    expect(entries.map((entry) => tocDepth(entry, entries))).toEqual([1, 2])
  })

  it("titles the block with its own title, none, or the default", () => {
    expect(tocTitle({ title: "Contents" })).toBe("Contents")
    expect(tocTitle({ title: "" })).toBe("")
    expect(tocTitle({})).toBe(TOC_DEFAULT_TITLE)
  })
})

describe("pageNumberLabel", () => {
  it("follows print's page numbering: start, offset and an uncounted cover", () => {
    expect(pageNumberLabel(1, {}, false)).toBe("1")
    expect(pageNumberLabel(1, {}, true)).toBe("")
    expect(pageNumberLabel(2, {}, true)).toBe("1")
    expect(pageNumberLabel(2, { pageNumberStart: 3 }, false)).toBe("")
    expect(pageNumberLabel(4, { pageNumberStart: 3, pageNumberOffset: 10 }, false)).toBe("12")
  })
})

describe("table of contents styles", () => {
  it("falls back to classic and lists three levels, two for compact", () => {
    expect(tocStyle({})).toBe("classic")
    expect(tocStyle({ style: "nonsense" })).toBe("classic")
    expect(tocStyle({ style: "minimal" })).toBe("minimal")
    expect(tocMaxLevel({})).toBe(3)
    expect(tocMaxLevel({ style: "compact" })).toBe(2)
    expect(tocMaxLevel({ style: "compact", depth: 4 })).toBe(4)
    expect(tocMaxLevel({ depth: 9 })).toBe(3)
  })

  it("keeps entries down to the deepest level", () => {
    const entry = (level: number) => ({ id: `h${level}`, blockId: `h${level}`, level, title: `T${level}` })
    expect(tocVisible([entry(1), entry(2), entry(3), entry(4)], 2).map((e) => e.level)).toEqual([1, 2])
  })
})
