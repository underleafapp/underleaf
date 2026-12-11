// Records function-plot SVGs from the TypeScript renderer:
//   bun crates/underleaf-render/tests/gen-plots.ts
import { writeFileSync } from "node:fs"
import { chartFigures } from "../../../packages/document-export/src/typst-figures"

const f = (expression: string, extra: Record<string, unknown> = {}) => ({ expression, ...extra })
const plot = (id: string, functions: unknown[], extra: Record<string, unknown> = {}) => ({ id, type: "plot", children: [{ text: "" }], functions, ...extra })
const nodes = [
  plot("p-sin", [f("sin(x)")]),
  plot("p-two", [f("x^2 - 3x + 2"), f("y = 2e^(-x/4)cos(3x)", { label: "Damped" })], { title: "Two curves", xAxisLabel: "x", yAxisLabel: "y" }),
  plot("p-tan", [f("tan(x)"), f("1/x"), f("ln(x)"), f("sqrt(x)")], { xMin: -6, xMax: 6 }),
  plot("p-range", [f("x**3", { color: "red" }), f("|x|")], { xMin: -2, xMax: 2, yMin: -4, yMax: 4, showGrid: false }),
  plot("p-swapped", [f("f(x) = 3x pi"), f("mod(x, 3)"), f("max(x, -x/2)"), f("round(x)/2"), f("pow(2, x)")], { xMin: 5, xMax: -5, showLegend: false }),
  plot("p-bad", [f("sin("), f("foo(x)"), f("x^")]),
  plot("p-empty", []),
  plot("p-blank", [f("  ")]),
  plot("p-flat", [f("5")]),
  plot("p-same", [f("x")], { xMin: 3, xMax: 3, yMin: 1, yMax: 1 }),
  plot("p-sup", [f("x^2 + x^(-1) - 2*x**3 + pi", { label: " " }), f("x^(2).5"), f("x^(12)"), f("sinh(x)/2 − cosh(x)")], { showLegend: true, title: "T".repeat(90) }),
  plot("p-big", [f("exp(x)"), f("1e3x"), f("2x^2·3"), f("-(-x)"), f("sin x"), f("cos 2x"), f("sec(x)"), f("floor(x) + ceil(x)")], { xMin: -20, xMax: 20 }),
  plot("p-nested", [f("(".repeat(70) + "x" + ")".repeat(70)), f("1+".repeat(200) + "x"), f("x".repeat(600))]),
]
const publishings: unknown[] = [{}, { theme: "report" }, { theme: "humanities", style: { surface: "slate", accent: "#ff8800" } }]
export const cases = publishings.map((publishing) => ({ publishing, content: nodes, figures: chartFigures(nodes, publishing as never) }))
if (import.meta.main) {
  writeFileSync(new URL("plots.json", import.meta.url), JSON.stringify({ cases }))
  console.log("recorded", Object.keys(cases[0]!.figures).length)
}
