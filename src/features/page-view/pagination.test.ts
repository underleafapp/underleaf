import { describe, expect, it } from "vitest"
import { paginate, type MeasuredBlock } from "./pagination"

// A page with 1000px of text area and 200px from one text area to the next.
const metrics = { contentHeight: 1000, jump: 200 }
const block = (id: string, height: number, extra: Partial<MeasuredBlock> = {}): MeasuredBlock => ({ id, kind: "keep", height, gapBefore: 10, ...extra })

describe("paginate", () => {
  it("leaves blocks that fit where they are", () => {
    const layout = paginate([block("a", 300, { gapBefore: 0 }), block("b", 300), block("c", 300)], metrics)
    expect(layout.pageCount).toBe(1)
    expect([...layout.placements.values()].map((placement) => placement.before)).toEqual([0, 0, 0])
  })

  it("moves a block that would cross the bottom margin to the top of the next page", () => {
    const layout = paginate([block("a", 600, { gapBefore: 0 }), block("b", 500)], metrics)
    const moved = layout.placements.get("b")!
    expect(moved.page).toBe(1)
    expect(moved.top).toBe(1200)
    // 610 was its natural top.
    expect(moved.before).toBe(590)
    expect(layout.pageCount).toBe(2)
  })

  it("fills the page after an explicit break and starts the next block on a new page, keeping its margin", () => {
    const layout = paginate([
      block("a", 100, { gapBefore: 0 }),
      block("break", 0, { kind: "break", gapBefore: 0 }),
      block("b", 100, { topMargin: 24 }),
    ], metrics)
    expect(layout.placements.get("break")!.fill).toBe(900)
    expect(layout.placements.get("b")).toMatchObject({ page: 1, top: 1224 })
    expect(layout.pageCount).toBe(2)
  })

  it("counts the empty page a trailing break opens", () => {
    const layout = paginate([block("a", 100, { gapBefore: 0 }), block("break", 0, { kind: "break" })], metrics)
    expect(layout.pageCount).toBe(2)
  })

  it("splits a paragraph between lines, keeping two lines on each side", () => {
    // Ten 20px lines starting at 850: seven fit before 1000.
    const lines = Array.from({ length: 10 }, (_, index) => (index + 1) * 20)
    const layout = paginate([block("a", 840, { gapBefore: 0 }), block("p", 200, { kind: "text" })], metrics, () => lines)
    const split = layout.placements.get("p")!
    expect(split.before).toBe(0)
    expect(split.splits).toEqual([{ offset: 140, size: 210 }])
    expect(layout.pageCount).toBe(2)

    // Nine lines fit: the break moves up so two lines go over.
    const nearly = paginate([block("a", 805, { gapBefore: 0 }), block("p", 200, { kind: "text" })], metrics, () => lines)
    expect(nearly.placements.get("p")!.splits).toEqual([{ offset: 160, size: 225 }])
  })

  it("moves a paragraph whole when fewer than two lines fit", () => {
    const lines = Array.from({ length: 10 }, (_, index) => (index + 1) * 20)
    const layout = paginate([block("a", 960, { gapBefore: 0 }), block("p", 200, { kind: "text" })], metrics, () => lines)
    expect(layout.placements.get("p")).toMatchObject({ page: 1, top: 1200, splits: [] })
  })

  it("keeps a heading with the block that follows it", () => {
    const layout = paginate([block("a", 900, { gapBefore: 0 }), block("h", 40, { kind: "heading" }), block("b", 300)], metrics)
    expect(layout.placements.get("h")).toMatchObject({ page: 1, top: 1200 })
    expect(layout.placements.get("b")).toMatchObject({ page: 1, top: 1250, before: 0 })
  })

  it("starts chapters on a new page but not the first block", () => {
    const layout = paginate([
      block("h1", 40, { kind: "heading", gapBefore: 0, breakBefore: true }),
      block("a", 100),
      block("h2", 40, { kind: "heading", breakBefore: true }),
    ], metrics)
    expect(layout.placements.get("h1")!.page).toBe(0)
    expect(layout.placements.get("h2")).toMatchObject({ page: 1, top: 1200 })
  })

  it("lets a block taller than a page run on from the top of a page", () => {
    const layout = paginate([block("a", 100, { gapBefore: 0 }), block("tall", 1500), block("b", 50)], metrics)
    expect(layout.placements.get("tall")).toMatchObject({ page: 1, top: 1200 })
    // It runs across the gap onto the third page; the next block follows it there.
    expect(layout.placements.get("b")).toMatchObject({ page: 2, top: 2710, before: 0 })
    expect(layout.pageCount).toBe(3)
  })
})
