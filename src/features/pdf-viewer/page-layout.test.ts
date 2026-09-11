import { describe, expect, it } from "vitest"
import { computePdfWindowLayout } from "./page-layout"

describe("computePdfWindowLayout", () => {
  it("keeps the first page anchored and includes a buffered window", () => {
    const layout = computePdfWindowLayout(0, 300, 10, 100, [])
    expect(layout.start).toBe(0)
    expect(layout.end).toBe(3)
    expect(layout.topOffset).toBe(0)
    expect(layout.bottomOffset).toBeGreaterThan(0)
  })

  it("uses measured heights while retaining estimates for unmeasured pages", () => {
    const layout = computePdfWindowLayout(450, 200, 5, 100, [120, 180])
    expect(layout.start).toBe(1)
    expect(layout.end).toBe(4)
    expect(layout.topOffset).toBe(136)
    expect(layout.bottomOffset).toBe(0)
  })

  it("never returns an invalid range for an empty document", () => {
    expect(computePdfWindowLayout(0, 300, 0, 100, [])).toEqual({
      start: 0,
      end: -1,
      topOffset: 0,
      bottomOffset: 0,
    })
  })
})
