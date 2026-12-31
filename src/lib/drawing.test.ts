import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  DRAWING_BOARD,
  DrawingRenderError,
  renderDrawingSvg,
  sanitizeStrokes,
  strokeIdAdvanceCount,
  advanceStrokeIdCounter,
} from "@underleaf/document-export/drawing"

const { mockNextId } = vi.hoisted(() => {
  let counter = 0
  return {
    mockNextId: vi.fn(() => ++counter),
  }
})

// The real drawesome modules (toSvg/toPng) are needed for the render tests,
// but the id counter is replaced so advanceStrokeIdCounter can be asserted
// without depending on cross-test module state.
vi.mock("drawesome", async () => {
  const actual = await vi.importActual<typeof import("drawesome")>("drawesome")
  return { ...actual, nextId: mockNextId }
})

const penStroke = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  pen: "pen",
  color: "#111111",
  size: 6,
  opacity: 1,
  points: [[0, 0, 0.5], [10, 10, 0.5], [20, 5, 0.5]],
  ...overrides,
})

describe("renderDrawingSvg", () => {
  it("draws default-ink strokes in the page's ink and leaves chosen colors alone", () => {
    const { svg } = renderDrawingSvg([penStroke(1), penStroke(2, { color: "#e03131" })], undefined, { ink: "#e7e9ee" })
    expect(svg).toContain('fill="#e7e9ee"')
    expect(svg).toContain('fill="#e03131"')
    expect(svg).not.toContain('fill="#111111"')
  })

  it("serializes strokes to a static svg with the board viewBox", () => {
    const { svg, viewBox } = renderDrawingSvg([penStroke(1)])
    expect(viewBox).toEqual({ width: 800, height: 600 })
    expect(svg).toContain(`viewBox="0 0 800 600"`)
    expect(svg).toContain("<path")
    expect(svg).toContain(`fill="#111111"`)
  })

  it("does not paint a background rect when the background is null", () => {
    const { svg } = renderDrawingSvg([penStroke(1)])
    expect(svg).not.toContain("<rect")
  })

  it("keeps eraser passes as masks", () => {
    const { svg } = renderDrawingSvg([penStroke(1), penStroke(2, { erase: true })])
    expect(svg).toContain("<mask")
  })

  it("renders empty strokes to an empty body", () => {
    const { svg } = renderDrawingSvg([])
    expect(svg).toContain("viewBox")
    expect(svg).not.toContain("<path")
  })

  it("returns an empty body for non-array input", () => {
    const { svg } = renderDrawingSvg(undefined as unknown)
    expect(svg).not.toContain("<path")
  })

  it("drops malformed strokes instead of failing", () => {
    const { svg } = renderDrawingSvg([
      penStroke(1),
      { id: "not-a-number", pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0, 1]] },
      { id: 3, pen: "pen", color: "#000", size: "big", opacity: 1, points: [[0, 0, 1]] },
      { id: 4, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0]] },
      "garbage" as unknown,
    ])
    expect(svg).toContain(`<path`)
    expect(svg).not.toContain("not-a-number")
  })

  it("throws a typed error for an invalid board", () => {
    expect(() => renderDrawingSvg([], { w: 0, h: 600 })).toThrow(DrawingRenderError)
    expect(() => renderDrawingSvg([], { w: Number.NaN, h: 600 })).toThrow(DrawingRenderError)
  })
})

describe("sanitizeStrokes", () => {
  it("returns an empty array for non-array input", () => {
    expect(sanitizeStrokes(null)).toEqual([])
    expect(sanitizeStrokes({})).toEqual([])
  })

  it("keeps only structurally valid strokes", () => {
    const out = sanitizeStrokes([
      penStroke(1),
      { id: 2, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0]] },
      { id: 3, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[0, 0, 1], [1, 1, Number.NaN]] },
    ])
    expect(out).toHaveLength(1)
  })
})
