import { describe, expect, it } from "vitest"
import { diagramMaxWidth } from "./mermaid-size"

describe("diagramMaxWidth", () => {
  it("shrinks a diagram to 0.9 of its natural width", () => {
    expect(diagramMaxWidth('<svg viewBox="0 0 400 100" width="400" height="100">')).toBeCloseTo(360)
  })

  it("caps a tall diagram at 10.5 cm high", () => {
    const max = diagramMaxWidth('<svg viewBox="0 0 400 600">')!
    expect(max).toBeCloseTo((((10.5 * 96) / 2.54) * 400) / 600)
  })

  it("lets a very tall diagram past that height rather than shrink its text below reading size", () => {
    expect(diagramMaxWidth('<svg viewBox="0 0 400 1000">')).toBeCloseTo(240)
  })

  it("falls back to width and height, and to nothing", () => {
    expect(diagramMaxWidth('<svg width="200px" height="100px">')).toBeCloseTo(180)
    expect(diagramMaxWidth("<svg>")).toBeUndefined()
  })
})
