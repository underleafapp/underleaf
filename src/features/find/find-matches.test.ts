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
