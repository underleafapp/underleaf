import { describe, expect, it } from "vitest"
import { CaretMap, type CaretLine, type PageCarets } from "./typst-carets"

const line = (page: number, top: number, start: number, text: string, left = 72): CaretLine => ({
  page,
  top,
  baseline: top + 8,
  bottom: top + 10,
  stops: Array.from({ length: text.length + 1 }, (_, i) => [start + i, left + i * 5] as [number, number]),
})

// "Hello world again" wraps after "world " (the space at 12 has no stop at the start of the next line).
const page1: PageCarets = [
  ["p1", [line(1, 100, 0, "Hello world"), line(1, 114, 12, "again")]],
  ["p2", [line(1, 140, 0, "Second paragraph")]],
]
const page2: PageCarets = [["p3", [line(2, 80, 0, "Over the page")]]]
const map = new CaretMap([page1, page2])

describe("CaretMap", () => {
  it("puts the caret where Typst set the character, the next line winning at a break", () => {
    expect(map.rect({ id: "p1", offset: 3 })).toEqual({ page: 1, x: 87, top: 100, bottom: 110 })
    expect(map.rect({ id: "p1", offset: 12 })).toEqual({ page: 1, x: 72, top: 114, bottom: 124 })
    expect(map.rect({ id: "p1", offset: 11 }, true)?.top).toBe(100)
  })

  it("hit-tests the nearest line, then the nearest stop", () => {
    expect(map.hit(1, 88, 105)).toMatchObject({ id: "p1", offset: 3, dy: 0 })
    expect(map.hit(1, 500, 145)).toMatchObject({ id: "p2", offset: 16 })
    expect(map.hit(2, 70, 0)).toMatchObject({ id: "p3", offset: 0, dy: 80 })
  })

  it("moves by line within an element, across elements and across pages", () => {
    expect(map.vertical({ id: "p1", offset: 3 }, 1, 87)).toEqual({ id: "p1", offset: 15 })
    expect(map.vertical({ id: "p1", offset: 15 }, 1, 87)).toEqual({ id: "p2", offset: 3 })
    expect(map.vertical({ id: "p2", offset: 3 }, 1, 87)).toEqual({ id: "p3", offset: 3 })
    expect(map.vertical({ id: "p3", offset: 3 }, -1, 87)).toEqual({ id: "p2", offset: 3 })
    expect(map.vertical({ id: "p1", offset: 3 }, -1, 87)).toBeUndefined()
  })

  it("finds line boundaries", () => {
    expect(map.lineBoundary({ id: "p1", offset: 14 }, "start")).toEqual({ id: "p1", offset: 12 })
    expect(map.lineBoundary({ id: "p1", offset: 3 }, "end")).toEqual({ id: "p1", offset: 11 })
  })

  it("highlights a selection line by line", () => {
    const boxes = map.selection(["p1", "p2"], { id: "p1", offset: 6 }, { id: "p2", offset: 6 })
    expect(boxes).toEqual([
      { page: 1, left: 102, right: 127, top: 100, bottom: 110 },
      { page: 1, left: 72, right: 97, top: 114, bottom: 124 },
      { page: 1, left: 72, right: 102, top: 140, bottom: 150 },
    ])
  })
})
