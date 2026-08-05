import { describe, it, expect } from "vitest"
import { createFuzzyIndex, searchFuzzy, substringFilter, filterWithFallback } from "./fuzzy-search"

interface Item {
  name: string
  desc: string
  category?: string
}

const items: Item[] = [
  { name: "Thesis Template", desc: "Academic writing", category: "academic" },
  { name: "Simple Report", desc: "A simple report", category: "report" },
  { name: "Blank Canvas", desc: "Start from scratch", category: "blank" },
]

const toText = (item: Item) => [item.name, item.desc, item.category ?? ""]

describe("substringFilter", () => {
  it("returns all items for an empty or whitespace query", () => {
    expect(substringFilter(items, "", toText)).toEqual(items)
    expect(substringFilter(items, "   ", toText)).toEqual(items)
  })

  it("matches case-insensitively", () => {
    expect(substringFilter(items, "SIMPLE", toText)).toEqual([items[1]])
    expect(substringFilter(items, "canvas", toText)).toEqual([items[2]])
  })

  it("does not throw on undefined or null text entries", () => {
    const ragged: Array<{ name: string; desc: string }> = [
      { name: "A", desc: "alpha" },
      { name: "B", desc: null as unknown as string },
      { name: "C", desc: undefined as unknown as string },
      { name: "D", desc: "" },
    ]
    const matches = substringFilter(ragged, "alp", (r) => [r.name, r.desc])
    expect(matches).toEqual([ragged[0]])
  })

  it("returns an empty array when nothing matches", () => {
    expect(substringFilter(items, "zzz", toText)).toEqual([])
  })
})

describe("filterWithFallback", () => {
  it("passes items through when the query is empty", () => {
    expect(filterWithFallback(items, null, " ", toText)).toEqual(items)
  })

  it("prefers substring matches over fuzzy results", () => {
    const index = createFuzzyIndex(items, ["name", "desc", "category"])
    expect(filterWithFallback(items, index, "Simple", toText)).toEqual([items[1]])
  })

  it("falls back to fuzzy search when no substring matches", () => {
    const index = createFuzzyIndex(items, ["name", "desc", "category"])
    const out = filterWithFallback(items, index, "thsis", toText)
    expect(out.map((i) => i.name)).toContain("Thesis Template")
  })

  it("returns all items when the index is null and no substring matches", () => {
    expect(filterWithFallback(items, null, "zzz", toText)).toEqual(items)
  })
})

describe("searchFuzzy", () => {
  it("returns matching items from the index", () => {
    const index = createFuzzyIndex(items, ["name", "desc", "category"])
    const out = searchFuzzy(index, "report")
    expect(out.map((i) => i.name)).toContain("Simple Report")
  })
})
