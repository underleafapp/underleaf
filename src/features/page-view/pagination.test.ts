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

  it("adds no blank page after a trailing break, as print adds none", () => {
    const layout = paginate([block("a", 100, { gapBefore: 0 }), block("break", 0, { kind: "break" })], metrics)
    expect(layout.pageCount).toBe(1)
  })

  it("splits a rows block between rows instead of moving it whole", () => {
    const rows = Array.from({ length: 10 }, (_, index) => (index + 1) * 20)
    const layout = paginate(
      [block("a", 950, { gapBefore: 0 }), block("code", 200, { kind: "rows" })],
      metrics,
      (id) => (id === "code" ? rows : undefined),
    )
    const placement = layout.placements.get("code")!
    expect(placement.page).toBe(0)
    expect(placement.splits.length).toBe(1)
  })

  it("keeps room for a table's header row at the top of each later page", () => {
    const rows = Array.from({ length: 100 }, (_, index) => (index + 1) * 30)
    const layout = paginate([block("table", 3000, { gapBefore: 0, kind: "rows", repeat: 30 })], metrics, () => rows)
    const [first, second] = layout.placements.get("table")!.splits
    // The first page holds 33 rows (990px); the next starts 30px below its top, so it holds 32.
    expect(first).toEqual({ offset: 990, size: 1200 + 30 - 990 })
    expect(second!.offset).toBe(990 + 32 * 30)
  })

  it("keeps room for the header row of a short table that is still taller than a page", () => {
    const rows = Array.from({ length: 40 }, (_, index) => (index + 1) * 40)
    const layout = paginate([block("table", 1600, { gapBefore: 0, kind: "keep", repeat: 40 })], metrics, () => rows)
    const [first] = layout.placements.get("table")!.splits
    expect(first!.size).toBe(1200 + 40 - first!.offset)
  })

  it("splits a code block taller than a page on the next page when its first line has no room at the foot of this one", () => {
    // A 60px first row (the code box's top padding and line) and then 2,000px of 20px rows, starting 20px above the page's foot.
    const rows = [60, ...Array.from({ length: 100 }, (_, index) => 60 + (index + 1) * 20)]
    const layout = paginate(
      [block("a", 970, { gapBefore: 0 }), block("code", 2060, { kind: "rows" })],
      metrics,
      (id) => (id === "code" ? rows : undefined),
    )
    const placement = layout.placements.get("code")!
    expect(placement.page).toBe(1)
    expect(placement.top).toBe(1200)
    // It runs over two more pages, so it opens a gap before each of them rather than running across them.
    expect(placement.splits.length).toBe(2)
    for (const split of placement.splits) expect(split.size).toBeGreaterThan(0)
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

  it("keeps a chapter heading and its first section heading with the text after them", () => {
    const layout = paginate([block("a", 880, { gapBefore: 0 }), block("h1", 40, { kind: "heading" }), block("h2", 30, { kind: "heading" }), block("b", 300)], metrics)
    expect(layout.placements.get("h1")).toMatchObject({ page: 1, top: 1200 })
    expect(layout.placements.get("h2")!.page).toBe(1)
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

  it("splits a table taller than a page between its rows instead of running across the gap", () => {
    // Sixty 25px rows (1500px) starting at 110.
    const rows = Array.from({ length: 60 }, (_, index) => (index + 1) * 25)
    const layout = paginate([block("a", 100, { gapBefore: 0 }), block("tall", 1500), block("b", 50)], metrics, (id) => (id === "tall" ? rows : undefined))
    const tall = layout.placements.get("tall")!
    // It stays where it starts and breaks after row 35 (bottom 875 + 110 = 985 fits before 1000).
    expect(tall).toMatchObject({ page: 0, top: 110 })
    expect(tall.splits).toEqual([{ offset: 875, size: 215 }])
    // The next block follows the last row on the second page.
    expect(layout.placements.get("b")!.page).toBe(1)
    expect(layout.pageCount).toBe(2)
  })

  it("keeps a table that fits on a page whole, even with rows to split at", () => {
    const rows = Array.from({ length: 20 }, (_, index) => (index + 1) * 25)
    const layout = paginate([block("a", 800, { gapBefore: 0 }), block("t", 500)], metrics, () => rows)
    expect(layout.placements.get("t")).toMatchObject({ page: 1, top: 1200, splits: [] })
  })

})
