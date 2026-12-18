import { describe, expect, it } from "vitest"
import { MAX_DRAWING_POINTS, sanitizeStrokes } from "./drawing"

describe("drawing strokes", () => {
  it("draws a drawing with too many points from an even share of them, ends kept", () => {
    const points = Array.from({ length: 300_000 }, (_, index) => [index % 800, index % 600, 0.5])
    const strokes = sanitizeStrokes([{ id: 1, pen: "pen", color: "#000000", size: 4, opacity: 1, points }])
    expect(strokes[0]!.points.length).toBeLessThanOrEqual(MAX_DRAWING_POINTS)
    expect(strokes[0]!.points[0]).toEqual(points[0])
    expect(strokes[0]!.points.at(-1)).toEqual(points.at(-1))
  })

  it("leaves an ordinary drawing as it is", () => {
    const stroke = { id: 1, pen: "pen", color: "#000000", size: 4, opacity: 1, points: [[1, 2], [3, 4], [5, 6]] }
    expect(sanitizeStrokes([stroke])).toEqual([stroke])
  })
})
