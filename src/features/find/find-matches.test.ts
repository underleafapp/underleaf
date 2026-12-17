import { describe, expect, it } from "vitest"
import { findMatches, matchRange, matchesInText } from "./find-matches"

describe("find matches", () => {
  it("finds non-overlapping hits, ignoring case unless asked", () => {
    expect(matchesInText("Aaaa aA", "aa", false)).toEqual([[0, 2], [2, 4], [5, 7]])
    expect(matchesInText("Aaaa aA", "aa", true)).toEqual([[1, 3]])
    expect(matchesInText("abc", "", false)).toEqual([])
  })

  it("walks nested blocks and never matches across blocks", () => {
    const doc = [
      { type: "p", children: [{ text: "re" }, { text: "sult", bold: true }] },
      { type: "ul", children: [{ type: "li", children: [{ text: "a result" }] }] },
      { type: "p", children: [{ text: "res" }] },
      { type: "p", children: [{ text: "ult" }] },
    ]
    expect(findMatches(doc, "result", false)).toEqual([
      { path: [0], start: 0, end: 6 },
      { path: [1, 0], start: 2, end: 8 },
    ])
  })

  it("maps a match that spans text nodes to a range", () => {
    const block = { type: "p", children: [{ text: "re" }, { text: "sult", bold: true }] }
    expect(matchRange(block as never, { path: [3], start: 0, end: 6 })).toEqual({ anchor: { path: [3, 0], offset: 0 }, focus: { path: [3, 1], offset: 4 } })
  })
})

describe("find in every kind of text", () => {
  it("finds text in paragraphs that hold links, inline math and footnote marks, and maps it through them", () => {
    const doc = [
      { type: "p", children: [{ text: "alpha " }, { type: "a", url: "https://x", children: [{ text: "alpha" }] }, { text: " and " }, { type: "inline_equation", texExpression: "\\alpha", children: [{ text: "" }] }, { text: " alpha" }] },
    ]
    const found = findMatches(doc, "alpha", false)
    expect(found.filter((m) => !m.field)).toEqual([
      { path: [0], start: 0, end: 5 },
      { path: [0], start: 6, end: 11 },
      { path: [0], start: 17, end: 22 },
    ])
    expect(found.filter((m) => m.field === "math")).toEqual([{ path: [0, 3], start: 1, end: 6, field: "math" }])
    expect(matchRange(doc[0] as never, found[1])).toEqual({ anchor: { path: [0, 1, 0], offset: 0 }, focus: { path: [0, 1, 0], offset: 5 } })
  })

  it("folds accents and compatibility forms, keeping the source offsets", () => {
    expect(matchesInText("Café crème", "cafe", false)).toEqual([[0, 4]])
    expect(matchesInText("Cafe\u0301 x", "café", false)).toEqual([[0, 5]])
    expect(matchesInText("ﬁnal", "fin", false)).toEqual([[0, 2]])
    expect(matchesInText("Résumé", "resume", true)).toEqual([])
  })

  it("finds words in captions and display equations, with no range to edit", () => {
    const doc = [
      { type: "img", url: "a.png", caption: [{ text: "A beta plot" }], children: [{ text: "" }] },
      { type: "equation", texExpression: "\\beta + 1", children: [{ text: "" }] },
    ]
    const found = findMatches(doc, "beta", false)
    expect(found.map((m) => m.field)).toEqual(["caption", "math"])
    expect(matchRange(doc[0] as never, found[0])).toBeUndefined()
  })
})
