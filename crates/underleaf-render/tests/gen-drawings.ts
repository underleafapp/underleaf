// Records drawing SVGs from the drawesome library through our renderer:
//   bun crates/underleaf-render/tests/gen-drawings.ts
import { writeFileSync } from "node:fs"
import { renderDrawingSvg } from "../../../packages/document-export/src/drawing"
import { compileDrawingShapes, DRAWING_SHAPE_EXAMPLE } from "../../../packages/document-core/src/drawing-shapes"

let seed = 12345
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
const pens = ["pencil", "pen", "fineliner", "marker", "highlighter", "brush", "fountain"]
let id = 0
const walk = (n: number, pressure: boolean, step = 14) => {
  let x = 50 + rnd() * 600, y = 50 + rnd() * 400, a = rnd() * 6.28
  return Array.from({ length: n }, () => { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * step * (0.3 + rnd()); y += Math.sin(a) * step * (0.3 + rnd()); return pressure ? [x, y, rnd()] : [x, y] })
}
const strokes: unknown[] = []
for (const pen of pens) {
  for (const [n, pressure, size] of [[2, false, 6], [40, false, 4], [60, true, 12], [1, false, 10], [8, true, 30]] as const) {
    strokes.push({ id: ++id, pen, color: pen === "pen" ? "#111111" : "#e03131", size, opacity: pen === "highlighter" ? 0.75 : 1, points: walk(n, pressure) })
  }
}
strokes.push({ id: ++id, pen: "pen", color: "#111111", size: 4, opacity: 1, points: [[10.5, 10.5], [10.5, 10.5]] })
strokes.push({ id: ++id, pen: "fineliner", color: "#1c7ed6", size: 3, opacity: 1, points: walk(30, false), shape: { simulatePressure: false, taper: 0 } })
strokes.push({ id: ++id, pen: "fountain", color: "#2f9e44", size: 9, opacity: 0.9, points: walk(30, false), shape: { nibAngle: 20, taper: 6 } })
const erased = [
  { id: ++id, pen: "marker", color: "#111111", size: 20, opacity: 1, points: walk(30, false) },
  { id: ++id, pen: "marker", color: "#f76707", size: 20, opacity: 1, points: walk(30, false), erase: true },
  { id: ++id, pen: "pencil", color: "#7048e8", size: 2, opacity: 1, points: walk(20, false) },
  { id: ++id, pen: "pen", color: "#111111", size: 5, opacity: 1, points: [[100, 100]], erase: true },
]
const junk = [{ id: "x", pen: "pen" }, { id: 1, pen: "pen", color: "#000", size: 1, opacity: 1, points: [] }, { id: 2, pen: "pen", color: "#000", size: 1, opacity: 1, points: [[1, "a"]] }, null, 5]
const shaped = compileDrawingShapes(DRAWING_SHAPE_EXAMPLE as never)
const sets: unknown[][] = [[], strokes, erased, junk, [...strokes.slice(0, 4), ...junk], shaped, [...shaped, ...erased]]
export const cases = sets.flatMap((s) => [undefined, "#e8e6e3"].map((ink) => ({ strokes: s, ink, svg: renderDrawingSvg(s, undefined, ink ? { ink } : {}).svg })))
if (import.meta.main) {
  writeFileSync(new URL("drawings.json", import.meta.url), JSON.stringify({ cases }))
  console.log("recorded", cases.length)
}
