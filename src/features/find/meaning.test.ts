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
