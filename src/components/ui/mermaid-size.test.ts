import { describe, expect, it } from "vitest"
import { diagramMaxWidth, isNarrowDiagram } from "./mermaid-size"

describe("diagramMaxWidth", () => {
  it("shrinks a diagram to 0.9 of its natural width", () => {
    expect(diagramMaxWidth('<svg viewBox="0 0 400 100" width="400" height="100">')).toBeCloseTo(360)
  })

  it("caps a tall diagram at 10.5 cm high", () => {
    const max = diagramMaxWidth('<svg viewBox="0 0 400 500">')!
    expect(max).toBeCloseTo((((10.5 * 96) / 2.54) * 400) / 500)
  })

  it("lets a very tall diagram past that height rather than shrink its text below reading size", () => {
    expect(diagramMaxWidth('<svg viewBox="0 0 400 1000">')).toBeCloseTo(300)
  })

  it("falls back to width and height, and to nothing", () => {
    expect(diagramMaxWidth('<svg width="200px" height="100px">')).toBeCloseTo(180)
    expect(diagramMaxWidth("<svg>")).toBeUndefined()
  })
})

describe("isNarrowDiagram", () => {
  it("is a diagram given about half the column or less", () => {
    for (const width of ["50%", "60%", 300, "300px"]) expect(isNarrowDiagram(width)).toBe(true)
    for (const width of ["61%", "100%", 600, undefined, null, ""]) expect(isNarrowDiagram(width)).toBe(false)
  })
})
