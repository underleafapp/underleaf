// Records chart and graph SVGs from the TypeScript renderer:
//   bun crates/underleaf-render/tests/gen-charts.ts
import { writeFileSync } from "node:fs"
import { chartFigures } from "../../../packages/document-export/src/typst-figures"

const L = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
const ds = (n: number, f = (i: number, j: number) => (i + 1) * 10 + j * 7 - (j === 3 ? 40 : 0)) => Array.from({ length: n }, (_, i) => ({ label: `Series ${i + 1}`, data: L.map((_, j) => f(i, j)) }))
const chart = (id: string, extra: Record<string, unknown>) => ({ id, type: "barchart", children: [{ text: "" }], labels: L, datasets: ds(2), ...extra })
const types = ["bar", "horizontalBar", "stackedBar", "stackedHorizontalBar", "line", "area", "scatter", "pie", "donut"]
const nodes: unknown[] = []
for (const t of types) {
  nodes.push(chart(`c-${t}`, { chartType: t, title: `A ${t} chart`, xAxisLabel: "Month", yAxisLabel: "Revenue" }))
  nodes.push(chart(`c-${t}-1`, { chartType: t, datasets: ds(1), showValues: true }))
  nodes.push(chart(`c-${t}-3`, { chartType: t, datasets: ds(3, (i, j) => (j % 2 ? -1 : 1) * (i + 2) * 1234.5 * (j + 1)), showLegend: true, showGrid: false, beginAtZero: true }))
}
nodes.push(chart("c-empty", { labels: [], datasets: [] }))
nodes.push(chart("c-colors", { chartType: "bar", datasets: [{ label: "A", data: [1, 2, 3, 4, 5, 6], color: "red" }, { label: "B & <C>", data: [6, 5, 4, 3, 2, 1], color: "#abc" }] }))
nodes.push(chart("c-pie-colors", { chartType: "pie", datasets: [{ label: "S", data: [5, 0, 25, 70, 1, 3], colors: ["#111111", "#222222"] }], labels: ["Alpha long label name here", "B", "C", "D", "E", "F"] }))
nodes.push(chart("c-long", { chartType: "horizontalBar", labels: ["A very long category name that keeps going and going", "b", "c", "d", "e", "f"], title: "T".repeat(100), barRadius: 6 }))
nodes.push(chart("c-many", { chartType: "line", labels: Array.from({ length: 40 }, (_, i) => `L${i}`), datasets: [{ label: "S", data: Array.from({ length: 40 }, (_, i) => Math.sin(i / 3) * 1e6) }] }))
nodes.push(chart("c-scatter-pts", { chartType: "scatter", datasets: [{ label: "P", data: [], points: [[1, 2], { x: 3, y: 5 }, [4.5, 1], ["x", 2]] }], showValues: true }))
nodes.push(chart("c-flat", { chartType: "line", datasets: [{ label: "F", data: [5, 5, 5, 5, 5, 5] }] }))
nodes.push(chart("c-big", { chartType: "bar", datasets: [{ label: "F", data: [2.5e9, 1.2e6, 25000, 1234, 0.125, -3e7] }], showValues: true }))
const publishings: unknown[] = [{}, { theme: "report" }, { theme: "humanities", style: { surface: "slate", accent: "#ff8800" } }, { theme: "editorial", style: { bodyFont: "inter", corners: "square" } }]
export const cases = publishings.map((publishing) => ({ publishing, content: nodes, figures: chartFigures(nodes, publishing as never) }))
if (import.meta.main) {
  writeFileSync(new URL("charts.json", import.meta.url), JSON.stringify({ cases }))
  console.log("recorded", Object.keys(cases[0]!.figures).length)
}
