import { beforeAll, describe, expect, it } from "vitest"
import { loadDocumentWasm } from "./markdown-parse"
import { plotSamples } from "./plot-samples"
import { normalizePlotData, renderPlotSvg } from "@underleaf/document-export/function-plot-svg"

beforeAll(loadDocumentWasm)

function render(node: Record<string, unknown>) {
  const model = normalizePlotData(node)
  return renderPlotSvg(model, plotSamples(model)!)
}

describe("function plot SVG", () => {
  it("draws each function as a curve with finite coordinates", () => {
    const { svg, description } = render({ functions: [{ expression: "sin(x)" }, { expression: "x^2/10", label: "Parabola" }], xMin: -5, xMax: 5, title: "T" })
    expect(svg.startsWith("<svg")).toBe(true)
    expect(svg).not.toMatch(/NaN|Infinity|undefined/)
    expect(svg.match(/<path d="M/g)).toHaveLength(2)
    expect(svg).toContain("Parabola")
    expect(description).toContain("y = sin(x)")
  })

  it("lifts the pen across asymptotes and undefined points", () => {
    const tan = render({ functions: [{ expression: "tan(x)" }], xMin: -6, xMax: 6 }).svg
    const path = /<path d="([^"]+)"/.exec(tan)![1]!
    expect(path.match(/M/g)!.length).toBeGreaterThanOrEqual(4)
    const log = render({ functions: [{ expression: "ln(x)" }], xMin: -5, xMax: 5 }).svg
    expect(log).not.toMatch(/NaN|Infinity/)
  })

  it("keeps fixed y bounds and swaps reversed ranges", () => {
    const model = normalizePlotData({ functions: [], xMin: 4, xMax: -4, yMin: 2, yMax: -2 })
    expect(model).toMatchObject({ xMin: -4, xMax: 4, yMin: -2, yMax: 2 })
  })

  it("reports unreadable functions and still renders", () => {
    const element = { functions: [{ expression: "sin(" }, { expression: "x" }] }
    expect(plotSamples(normalizePlotData(element))).toEqual([{ error: expect.stringMatching(/./) }, { samples: expect.any(Array) }])
    expect(render(element).svg).toContain("Can’t read")
    expect(render({ functions: [] }).svg).toContain("Add a function")
  })

  it("escapes labels", () => {
    expect(render({ functions: [{ expression: "x", label: "<b>&" }] , showLegend: true }).svg).toContain("&lt;b&gt;&amp;")
  })
})
