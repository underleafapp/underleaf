import { describe, it, expect } from "vitest"
import { deepEqual, computeChanges } from "./diff-utils"
import type { Block } from "@/types/block"

function makeBlock(id: string, type: Block["type"] = "section", data: Record<string, unknown> = {}): Block {
  return { id, type, data }
}

describe("deepEqual", () => {
  it("returns true for equal primitives", () => {
    expect(deepEqual(1, 1)).toBe(true)
    expect(deepEqual("a", "a")).toBe(true)
    expect(deepEqual(true, true)).toBe(true)
    expect(deepEqual(null, null)).toBe(true)
    expect(deepEqual(undefined, undefined)).toBe(true)
  })

  it("returns false for different primitives", () => {
    expect(deepEqual(1, 2)).toBe(false)
    expect(deepEqual("a", "b")).toBe(false)
    expect(deepEqual(true, false)).toBe(false)
    expect(deepEqual(null, undefined)).toBe(false)
  })

  it("returns true for equal objects with different key order", () => {
    const a = { x: 1, y: 2 }
    const b = { y: 2, x: 1 }
    expect(deepEqual(a, b)).toBe(true)
  })

  it("returns false for different objects", () => {
    const a = { x: 1, y: 2 }
    const b = { x: 1, y: 3 }
    expect(deepEqual(a, b)).toBe(false)
  })

  it("returns true for equal arrays", () => {
    expect(deepEqual([1, 2, 3], [1, 2, 3])).toBe(true)
  })

  it("returns false for different length arrays", () => {
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false)
  })

  it("returns false for different arrays", () => {
    expect(deepEqual([1, 2, 3], [1, 2, 4])).toBe(false)
  })

  it("handles nested objects", () => {
    const a = { a: { b: { c: 1 } } }
    const b = { a: { b: { c: 1 } } }
    expect(deepEqual(a, b)).toBe(true)
  })

  it("detects differences in nested objects", () => {
    const a = { a: { b: { c: 1 } } }
    const b = { a: { b: { c: 2 } } }
    expect(deepEqual(a, b)).toBe(false)
  })

  it("handles arrays of objects", () => {
    const a = [{ x: 1 }, { y: 2 }]
    const b = [{ x: 1 }, { y: 2 }]
    expect(deepEqual(a, b)).toBe(true)
  })

  it("compares different types as false", () => {
    expect(deepEqual(42, "42")).toBe(false)
    expect(deepEqual([], {})).toBe(false)
  })

  it("handles empty objects", () => {
    expect(deepEqual({}, {})).toBe(true)
  })

  it("handles empty arrays", () => {
    expect(deepEqual([], [])).toBe(true)
  })

  it("treats NaN as equal (fast-deep-equal semantics)", () => {
    expect(deepEqual(NaN, NaN)).toBe(true)
  })

  it("treats same Date reference as equal", () => {
    const d = new Date()
    expect(deepEqual(d, d)).toBe(true)
  })

  it("compares arrays vs objects as false", () => {
    expect(deepEqual([], {})).toBe(false)
  })

  it("handles objects with different key lengths", () => {
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  })

  it("handles objects with different keys", () => {
    expect(deepEqual({ a: 1 }, { b: 1 })).toBe(false)
  })

  it("handles deeply nested arrays of objects", () => {
    const a = { items: [{ x: 1, y: [1, 2] }] }
    const b = { items: [{ x: 1, y: [1, 2] }] }
    expect(deepEqual(a, b)).toBe(true)
  })

  it("detects deep nested array differences", () => {
    const a = { items: [{ x: 1, y: [1, 2] }] }
    const b = { items: [{ x: 1, y: [1, 3] }] }
    expect(deepEqual(a, b)).toBe(false)
  })
})

describe("computeChanges", () => {
  it("returns empty for identical arrays", () => {
    const a = [makeBlock("1"), makeBlock("2")]
    expect(computeChanges(a, a)).toEqual([])
  })

  it("detects added blocks", () => {
    const snapshot = [makeBlock("1")]
    const current = [makeBlock("1"), makeBlock("2")]
    const changes = computeChanges(snapshot, current)
    expect(changes.filter(c => c.operation === "added")).toHaveLength(1)
    expect(changes.filter(c => c.operation === "added")[0]).toMatchObject({ blockId: "2", operation: "added" })
  })

  it("detects removed blocks", () => {
    const snapshot = [makeBlock("1"), makeBlock("2")]
    const current = [makeBlock("1")]
    const changes = computeChanges(snapshot, current)
    expect(changes.filter(c => c.operation === "removed")).toHaveLength(1)
    expect(changes.filter(c => c.operation === "removed")[0]).toMatchObject({ blockId: "2", operation: "removed" })
  })

  it("detects modified blocks", () => {
    const snapshot = [makeBlock("1", "section", { heading: "Old", content: "Old content" })]
    const current = [makeBlock("1", "section", { heading: "New", content: "New content" })]
    const changes = computeChanges(snapshot, current)
    expect(changes.filter(c => c.operation === "modified")).toHaveLength(1)
    const mod = changes.find(c => c.operation === "modified")
    expect(mod).toMatchObject({ blockId: "1", operation: "modified" })
  })

  it("detects reordered blocks", () => {
    const snapshot = [
      makeBlock("1", "section", { heading: "A" }),
      makeBlock("2", "section", { heading: "B" }),
      makeBlock("3", "section", { heading: "C" }),
    ]
    const current = [
      makeBlock("3", "section", { heading: "C" }),
      makeBlock("1", "section", { heading: "A" }),
      makeBlock("2", "section", { heading: "B" }),
    ]
    const changes = computeChanges(snapshot, current)
    expect(changes.filter(c => c.operation === "reordered")).toHaveLength(1)
  })

  it("does not detect reorder with only one block", () => {
    const snapshot = [makeBlock("1")]
    const current = [makeBlock("1")]
    expect(computeChanges(snapshot, current)).toEqual([])
  })

  it("detects multiple change types simultaneously", () => {
    const snapshot = [
      makeBlock("1", "section", { heading: "Old" }),
      makeBlock("2"),
      makeBlock("3"),
    ]
    const current = [
      makeBlock("1", "section", { heading: "New" }),
      makeBlock("2"),
      makeBlock("4"),
    ]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "modified" && c.blockId === "1")).toBe(true)
    expect(changes.some(c => c.operation === "removed" && c.blockId === "3")).toBe(true)
    expect(changes.some(c => c.operation === "added" && c.blockId === "4")).toBe(true)
  })

  it("ignores blocks with same id and same data", () => {
    const block = makeBlock("1", "section", { heading: "Same" })
    const snapshot = [block]
    const current = [{ ...block, data: { ...block.data } }]
    expect(computeChanges(snapshot, current)).toEqual([])
  })

  it("handles empty snapshot and current", () => {
    expect(computeChanges([], [])).toEqual([])
  })

  it("detects all blocks as added when snapshot is empty", () => {
    const current = [makeBlock("1"), makeBlock("2")]
    const changes = computeChanges([], current)
    expect(changes.filter(c => c.operation === "added")).toHaveLength(2)
  })

  it("detects all blocks as removed when current is empty", () => {
    const snapshot = [makeBlock("1"), makeBlock("2")]
    const changes = computeChanges(snapshot, [])
    expect(changes.filter(c => c.operation === "removed")).toHaveLength(2)
  })

  it("includes blockName and blockType in change records", () => {
    const snapshot = [makeBlock("1", "code", { code: "old" })]
    const current = [{ id: "1", type: "code", name: "My Code", data: { code: "new" } } as Block]
    const changes = computeChanges(snapshot, current)
    const mod = changes.find(c => c.operation === "modified")
    expect(mod).toBeDefined()
    expect(mod!.blockType).toBe("code")
    expect(mod!.blockName).toBe("My Code")
  })

  it("detects reorder only when stable blocks change order", () => {
    const snapshot = [
      makeBlock("1", "section", { heading: "A" }),
      makeBlock("2", "section", { heading: "B" }),
      makeBlock("3", "section", { heading: "C" }),
    ]
    const current = [
      makeBlock("3", "section", { heading: "C" }),
      makeBlock("2", "section", { heading: "B" }),
      makeBlock("1", "section", { heading: "A" }),
    ]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "reordered")).toBe(true)
    expect(changes.filter(c => c.operation === "modified")).toHaveLength(0)
  })

  it("does not detect reorder when all blocks are new", () => {
    const snapshot = [makeBlock("1"), makeBlock("2")]
    const current = [makeBlock("3"), makeBlock("4")]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "reordered")).toBe(false)
  })

  it("does not detect reorder with only one stable block", () => {
    const snapshot = [
      makeBlock("1", "section", { heading: "A" }),
      makeBlock("2", "section", { heading: "Old" }),
    ]
    const current = [
      makeBlock("2", "section", { heading: "New" }),
      makeBlock("1", "section", { heading: "A" }),
    ]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "reordered")).toBe(false)
  })

  it("detects data change as modified on same id", () => {
    const snapshot = [makeBlock("1", "section", { heading: "H" })]
    const current = [makeBlock("1", "code", { code: "c" })]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "modified")).toBe(true)
  })

  it("detects type change as modified", () => {
    const snapshot = [makeBlock("1", "section", { heading: "H" })]
    const current = [{ id: "1", type: "code", data: { code: "c" } } as Block]
    const changes = computeChanges(snapshot, current)
    expect(changes.some(c => c.operation === "modified")).toBe(true)
  })

  it("preserves before and after in modified records", () => {
    const before = makeBlock("1", "section", { heading: "Old" })
    const after = makeBlock("1", "section", { heading: "New" })
    const changes = computeChanges([before], [after])
    const mod = changes.find(c => c.operation === "modified")
    expect(mod!.before).toEqual(before)
    expect(mod!.after).toEqual(after)
  })
})
