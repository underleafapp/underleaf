// @vitest-environment node
import { describe, it, expect } from "vitest"
import { computeBlocksVersion } from "./types"

describe("computeBlocksVersion", () => {
  it("returns 0 for empty array", () => {
    expect(computeBlocksVersion([])).toBe(0)
  })

  it("returns 0 for null or undefined", () => {
    expect(computeBlocksVersion(null as any)).toBe(0)
    expect(computeBlocksVersion(undefined as any)).toBe(0)
  })

  it("skips non-object entries", () => {
    expect(computeBlocksVersion([null, "string", 42, undefined] as any)).toBe(0)
  })

  it("skips entries without id or type", () => {
    const blocks = [{ noId: true }, { alsoNoType: "x" }]
    expect(computeBlocksVersion(blocks as any)).toBe(0)
  })

  it("produces a non-zero hash for a single block with id and type", () => {
    const blocks = [{ id: "abc", type: "section" }]
    expect(computeBlocksVersion(blocks)).toBeGreaterThan(0)
  })

  it("produces different hashes for different block IDs", () => {
    const a = computeBlocksVersion([{ id: "aaa", type: "section" }])
    const b = computeBlocksVersion([{ id: "bbb", type: "section" }])
    expect(a).not.toBe(b)
  })

  it("produces different hashes for different block types", () => {
    const a = computeBlocksVersion([{ id: "1", type: "section" }])
    const b = computeBlocksVersion([{ id: "1", type: "code" }])
    expect(a).not.toBe(b)
  })

  it("produces different hashes for blocks in different order (order-sensitive)", () => {
    const a = computeBlocksVersion([
      { id: "1", type: "section" },
      { id: "2", type: "code" },
    ])
    const b = computeBlocksVersion([
      { id: "2", type: "code" },
      { id: "1", type: "section" },
    ])
    expect(a).not.toBe(b)
  })

  it("does not depend on data field", () => {
    const a = computeBlocksVersion([{ id: "1", type: "section", data: { x: 1 } }])
    const b = computeBlocksVersion([{ id: "1", type: "section", data: { x: 2 } }])
    expect(a).toBe(b)
  })

  it("handles mixed valid and invalid entries", () => {
    const result = computeBlocksVersion([
      null,
      { id: "1", type: "cover" },
      "invalid" as any,
      { id: "2", type: "toc" },
    ])
    expect(result).toBeGreaterThan(0)
  })

  it("is deterministic (same input = same output)", () => {
    const blocks = [
      { id: "a1", type: "code" },
      { id: "b2", type: "math" },
      { id: "c3", type: "section" },
    ]
    expect(computeBlocksVersion(blocks)).toBe(computeBlocksVersion([...blocks]))
  })
})
