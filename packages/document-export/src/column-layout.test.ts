import { describe, expect, it } from "vitest"
import { COLUMN_LAYOUTS, columnFlexStyle, columnShare, matchColumnLayout } from "./column-layout"

describe("side-by-side column layout", () => {
  it("uses the stored percentage as a share of the row after its gaps", () => {
    expect(columnShare("66.67%")).toBeCloseTo(66.67)
    expect(columnFlexStyle("25%")).toEqual({ flex: "25 1 0%", minWidth: 0 })
  })

  it("gives a column with no usable width an equal share", () => {
    for (const width of [undefined, "", "auto", "200px", "0%", "-5%", 40]) expect(columnShare(width)).toBe(1)
  })

  it("matches a row to the layout menu by proportion, whatever the stored total", () => {
    expect(matchColumnLayout(["50%", "50%"])).toBe(COLUMN_LAYOUTS[0])
    expect(matchColumnLayout(["33%", "33%", "33%"])?.label).toBe("Three even columns")
    expect(matchColumnLayout(["70%", "30%"])).toBeUndefined()
    expect(matchColumnLayout(["25%", "50%", "25%"])).toBeUndefined()
  })
})
