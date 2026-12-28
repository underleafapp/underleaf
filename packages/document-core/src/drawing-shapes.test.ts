import { describe, expect, it } from "vitest"
import { compileDrawingShapes, textWidth, type DrawingShape } from "./drawing-shapes"
import { DRAWING_NODE_DATA_SCHEMA } from "./schema"
const box: DrawingShape = { kind: "rect", id: "a", at: [10, 10], size: [20, 10], label: "Box" }

describe("drawing shapes", () => {
  it("compiles every shape kind into valid strokes on the 800 × 600 board", () => {
    const shapes: DrawingShape[] = [
      box,
      { kind: "line", from: [0, 0], to: [100, 75] },
      { kind: "arrow", from: [10, 50], to: [60, 50], head: "both", dashed: true, label: "flow" },
      { kind: "ellipse", center: [80, 30], radius: [10, 5], fill: "#dcfce7" },
      { kind: "polygon", points: [[40, 40], [50, 48], [44, 58]] },
      { kind: "polyline", points: [[1, 1], [2, 5], [9, 3]] },
      { kind: "curve", points: [[10, 65], [25, 50], [40, 68]], closed: true },
      { kind: "text", at: [50, 2], text: "Title (v2) ünïcode", align: "center" },
    ]
    const strokes = compileDrawingShapes(shapes)
    expect(strokes.length).toBeGreaterThan(shapes.length)
    expect(DRAWING_NODE_DATA_SCHEMA.safeParse({ strokes, shapes }).success).toBe(true)
    for (const stroke of strokes) {
      expect(Number.isInteger(stroke.id)).toBe(false)
      for (const [x, y] of stroke.points) {
        expect(x).toBeGreaterThan(-50)
        expect(x).toBeLessThan(850)
        expect(y).toBeGreaterThan(-50)
        expect(y).toBeLessThan(650)
      }
    }
    expect(new Set(strokes.map((stroke) => stroke.id)).size).toBe(strokes.length)
    expect(new Set(strokes.map((stroke) => stroke.shapeId))).toEqual(new Set(["a", "shape-2", "shape-3", "shape-4", "shape-5", "shape-6", "shape-7", "shape-8"]))
  })

  it("is deterministic, so a drawing round trips through its shapes", () => {
    expect(compileDrawingShapes([box])).toEqual(compileDrawingShapes([box]))
  })

  it("accepts the agent's anchor syntax and resolves forward references without rewriting the source", () => {
    const shapes: DrawingShape[] = [
      { kind: "arrow", from: "a.right", to: "b.left" },
      { kind: "ellipse", id: "b", center: { ref: "a", anchor: "right", dx: 30 }, radius: 5 },
      box,
    ]
    const strokes = compileDrawingShapes(shapes)
    expect(DRAWING_NODE_DATA_SCHEMA.parse({ shapes, strokes }).shapes).toEqual(shapes)
    expect(strokes).toEqual(compileDrawingShapes([
      { kind: "arrow", from: [30, 15], to: [55, 15] },
      { kind: "ellipse", id: "b", center: [60, 15], radius: 5 },
      box,
    ]))
    expect(compileDrawingShapes([{ kind: "text", id: "cycle", at: "cycle", text: "x" }])).toEqual([])
  })

  it("measures lettering so agents can size boxes", () => {
    expect(textWidth("AB", 6)).toBeCloseTo(4 + 1.4 + 4)
    expect(textWidth("ab", 6)).toBeLessThan(textWidth("AB", 6))
  })

})
