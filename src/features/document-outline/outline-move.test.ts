import { describe, expect, it } from "vitest"
import { outlineEntryRange, planOutlineMove } from "./outline-move"

const doc = [
  { id: "a", type: "h1", children: [{ text: "A" }] },
  { id: "a1", type: "p", children: [{ text: "" }] },
  { id: "a2", type: "h2", children: [{ text: "A.2" }] },
  { id: "t", type: "table", children: [] },
  { id: "b", type: "h1", children: [{ text: "B" }] },
  { id: "b1", type: "p", children: [{ text: "" }] },
  { id: "c", type: "h1", children: [{ text: "C" }] },
]

function apply(nodes: typeof doc, fromId: string, beforeId: string | null): string[] {
  const move = planOutlineMove(nodes, fromId, beforeId)
  if (!move) return nodes.map((node) => node.id)
  const rest = nodes.slice()
  const taken = rest.splice(move.start, move.end - move.start + 1)
  rest.splice(move.to, 0, ...taken)
  return rest.map((node) => node.id)
}

describe("outline reordering", () => {
  it("carries a heading's section down to the next heading at its level", () => {
    expect(outlineEntryRange(doc, "a")).toEqual({ start: 0, end: 3 })
    expect(outlineEntryRange(doc, "a2")).toEqual({ start: 2, end: 3 })
    expect(outlineEntryRange(doc, "t")).toEqual({ start: 3, end: 3 })
    expect(outlineEntryRange(doc, "c")).toEqual({ start: 6, end: 6 })
  })

  it("moves sections and objects backward, forward and to the end", () => {
    expect(apply(doc, "b", "a")).toEqual(["b", "b1", "a", "a1", "a2", "t", "c"])
    expect(apply(doc, "a", "c")).toEqual(["b", "b1", "a", "a1", "a2", "t", "c"])
    expect(apply(doc, "a", null)).toEqual(["b", "b1", "c", "a", "a1", "a2", "t"])
    expect(apply(doc, "t", "c")).toEqual(["a", "a1", "a2", "b", "b1", "t", "c"])
  })

  it("does nothing when the drop lands on or inside the moved section", () => {
    expect(planOutlineMove(doc, "a", "a")).toBeNull()
    expect(planOutlineMove(doc, "a", "t")).toBeNull()
    expect(planOutlineMove(doc, "a", "b")).toBeNull()
    expect(planOutlineMove(doc, "c", null)).toBeNull()
    expect(planOutlineMove(doc, "missing", "a")).toBeNull()
  })
})
