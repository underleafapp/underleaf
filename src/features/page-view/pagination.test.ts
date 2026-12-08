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

  describe("with the engine's pages", () => {
    const lines = (count: number, height = 20) => Array.from({ length: count }, (_, index) => (index + 1) * height)

    it("starts a block on the engine's page even when it would fit on this one", () => {
      const layout = paginate([block("a", 300, { gapBefore: 0 }), block("b", 100)], metrics, undefined, 0, (id) => (id === "b" ? { page: 1 } : undefined))
      expect(layout.placements.get("b")).toMatchObject({ page: 1, top: 1200 })
    })

    it("keeps a heading where the engine kept it instead of moving it with what follows", () => {
      const blocks = [block("a", 900, { gapBefore: 0 }), block("h", 40, { kind: "heading" }), block("p", 200, { kind: "text" })]
      const layout = paginate(blocks, metrics, () => lines(10), 0, (id) => ({ page: id === "p" ? 1 : 0 }))
      expect(layout.placements.get("h")!.page).toBe(0)
      expect(layout.placements.get("p")!.page).toBe(1)
    })

    it("breaks a paragraph after the line where the engine broke it", () => {
      const blocks = [block("a", 700, { gapBefore: 0 }), block("p", 400, { kind: "text" })]
      // By height, 14 of the 20 lines fit; the engine put only 12 on the first page.
      const layout = paginate(blocks, metrics, () => lines(20), 0, (id) => (id === "p" ? { page: 0, lineCount: 20, breaks: [12] } : undefined))
      const split = layout.placements.get("p")!.splits
      expect(split).toHaveLength(1)
      expect(split[0]!.offset).toBe(240)
      expect(split[0]!.size).toBe(1200 - (710 + 240))
    })

    it("decides by itself while the screen's lines differ from the engine's", () => {
      const blocks = [block("a", 700, { gapBefore: 0 }), block("p", 400, { kind: "text" })]
      const layout = paginate(blocks, metrics, () => lines(20), 0, () => ({ page: 0, lineCount: 19, breaks: [12] }))
      expect(layout.placements.get("p")!.splits[0]!.offset).toBe(280)
    })

    it("does not let a paragraph the engine kept whole run into the bottom margin when the screen's lines are taller", () => {
      const blocks = [block("a", 900, { gapBefore: 0 }), block("p", 100, { kind: "text" })]
      const layout = paginate(blocks, metrics, () => lines(5), 0, (id) => (id === "p" ? { page: 0, lineCount: 5, breaks: [] } : undefined))
      const placed = layout.placements.get("p")!
      // Three lines stay on the page (910 + 60), two go over; none passes 1000.
      expect(placed.splits).toHaveLength(1)
      expect(placed.splits[0]!.offset).toBe(60)
    })

    it("moves a heading with its paragraph when the paragraph would run past the page on screen", () => {
      const blocks = [block("a", 930, { gapBefore: 0 }), block("h", 40, { kind: "heading" }), block("p", 100, { kind: "text" })]
      const layout = paginate(blocks, metrics, () => lines(5), 0, () => ({ page: 0, lineCount: 5, breaks: [] }))
      expect(layout.placements.get("h")!.page).toBe(1)
      expect(layout.placements.get("p")!.page).toBe(1)
    })

    it("puts a block where the engine put it, pulling it back up but never into the block above", () => {
      const run = (top: number) => paginate([block("a", 600, { gapBefore: 0 }), block("b", 100)], metrics, undefined, 0, (id) => (id === "b" ? { page: 0, top } : undefined)).placements.get("b")!
      // The flow would put it at 610.
      expect(run(650)).toMatchObject({ top: 650, before: 40, anchored: true })
      expect(run(603)).toMatchObject({ top: 603, before: -7, anchored: true })
      expect(run(500)).toMatchObject({ top: 600, before: -10, anchored: true })
    })

    it("keeps a block on the engine's page when the screen's spacing makes it overflow by a few pixels", () => {
      const blocks = [block("a", 900, { gapBefore: 0 }), block("fig", 140)]
      // The engine has the figure at 855 on this page; flowing, it would start at 910 and not fit.
      const layout = paginate(blocks, metrics, undefined, 0, (id) => (id === "fig" ? { page: 0, top: 900 } : undefined))
      expect(layout.placements.get("fig")).toMatchObject({ page: 0, top: 900 })
    })

    it("skips readLines for non-overflowing paragraphs when the engine has no page break", () => {
      const blocks = [
        block("p1", 120, { gapBefore: 0, kind: "text" }),
        block("p2", 140, { gapBefore: 10, kind: "text" }),
        block("h1", 40, { gapBefore: 20, kind: "heading" }),
        block("p3", 100, { gapBefore: 10, kind: "text" }),
      ]
      let readCount = 0
      const layout = paginate(
        blocks,
        metrics,
        () => {
          readCount += 1
          return lines(5)
        },
        0,
        () => ({ page: 0, lineCount: 5, breaks: [] }),
      )
      expect(readCount).toBe(0)
      expect(layout.pageCount).toBe(1)
    })

    it("reads lines when the engine reports a break even if DOM heights seem to fit", () => {
      const blocks = [block("p1", 700, { gapBefore: 0 }), block("p2", 250, { kind: "text" })]
      let readCount = 0
      const layout = paginate(
        blocks,
        metrics,
        () => {
          readCount += 1
          return lines(10)
        },
        0,
        (id) => (id === "p2" ? { page: 0, lineCount: 10, breaks: [6] } : { page: 0, lineCount: 20, breaks: [] }),
      )
      expect(readCount).toBe(1)
      expect(layout.placements.get("p2")!.splits).toHaveLength(1)
    })
  })
})
