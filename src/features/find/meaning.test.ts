import { describe, expect, it } from "vitest"
import { collectPassages, parseMeaningAnswer, passageList } from "./meaning"

const doc = [
  { type: "h1", id: "a", children: [{ text: "Data retention" }] },
  { type: "ul", id: "b", children: [{ type: "li", children: [{ text: "Logs are kept " }, { text: "30 days", bold: true }] }] },
  { type: "p", id: "c", children: [{ text: "   " }] },
  { type: "p", id: "d", children: [{ text: "Liability is capped." }] },
]

describe("find by meaning", () => {
  it("numbers text blocks and keeps the nearest block id", () => {
    const passages = collectPassages(doc)
    expect(passages.map((p) => [p.n, p.blockId, p.text])).toEqual([[1, "a", "Data retention"], [2, "b", "Logs are kept 30 days"], [3, "d", "Liability is capped."]])
    expect(passageList(passages)).toBe("[1] Data retention\n[2] Logs are kept 30 days\n[3] Liability is capped.")
  })

  it("reads the answer, ignoring prose, repeats and unknown numbers", () => {
    const passages = collectPassages(doc)
    expect(parseMeaningAnswer("Sure: [2, 1, 2, 9]", passages).map((p) => p.blockId)).toEqual(["b", "a"])
    expect(parseMeaningAnswer("[]", passages)).toEqual([])
    expect(parseMeaningAnswer("none", passages)).toEqual([])
  })
})

describe("reading the answer and long documents", () => {
  const doc = Array.from({ length: 5 }, (_, i) => ({ type: "p", id: `b${i + 1}`, children: [{ text: `passage ${i + 1}` }] }))
  it("reads the first array of numbers only, and whole passage numbers only", () => {
    const passages = collectPassages(doc)
    expect(parseMeaningAnswer("[see note] The list: [3, 1]", passages).map((p) => p.blockId)).toEqual(["b3", "b1"])
    expect(parseMeaningAnswer("[-1, 3.7, 1e400, 2]", passages).map((p) => p.blockId)).toEqual(["b2"])
  })
  it("says when a long document was cut", () => {
    expect(collectPassages(doc).cut).toBeFalsy()
    const long = Array.from({ length: 400 }, (_, i) => ({ type: "p", id: `l${i}`, children: [{ text: `line ${i}` }] }))
    const passages = collectPassages(long)
    expect(passages).toHaveLength(300)
    expect(passages.cut).toBe(true)
  })
})
