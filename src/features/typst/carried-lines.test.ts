import { describe, expect, it } from "vitest"
import { carriedLines } from "./typst-layout"
import type { EngineLine } from "./protocol"

const line = (start: number): EngineLine => ({ start, page: 1, top: 0, baseline: 0, bottom: 0, hyphen: false })

describe("carriedLines", () => {
  it("moves the lines after an insertion and keeps the ones before", () => {
    // "aaaa bbbb cccc" with lines at 0, 5, 10; type "x" at 7.
    const lines = carriedLines("aaaa bbbb cccc", "aaaa bbxbb cccc", [line(0), line(5), line(10)])
    expect(lines.map((each) => each.start)).toEqual([0, 5, 11])
  })

  it("drops a line that started inside a deleted stretch", () => {
    const lines = carriedLines("aaaa bbbb cccc", "aaaa cccc", [line(0), line(5), line(10)])
    expect(lines.map((each) => each.start)).toEqual([0, 5])
  })
})
