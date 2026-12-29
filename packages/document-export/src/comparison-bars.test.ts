import { describe, expect, it } from "vitest"
import { renderChartSvg } from "./chart-svg"

const chart = { chartType: "horizontalBar", labels: ["April", "May"], datasets: [{ data: [25, 18] }], showGrid: false, showValues: true }

describe("column-width comparisons", () => {
  it("keeps short trend labels readable at report width", () => {
    const { svg } = renderChartSvg({ chartType: "line", labels: ["Jan", "Feb", "Mar"], yAxisLabel: "Percent",
      datasets: [{ label: "On time", data: [90,92,95] }, { label: "Returns", data: [5,4,3] }] })
    expect(svg).toContain(">Returns</text>")
    expect(svg).toContain(">92</text>")
    expect(svg).toContain(">4</text>")
    expect(Math.min(...Array.from(svg.matchAll(/font-size="([\d.]+)"/g), m => Number(m[1])))).toBeGreaterThanOrEqual(13)
  })
  it("respects hidden values and leaves close series unlabelled", () => {
    const trend = { chartType: "line", labels: ["Jan", "Feb"], datasets: [{ data: [91, 93] }, { data: [3, 2] }] }
    expect(renderChartSvg({ ...trend, showValues: false }).svg).not.toContain(">93</text>")
    expect(renderChartSvg({ ...trend, datasets: [...trend.datasets.slice(0, 1), { data: [92, 94] }], beginAtZero: true }).svg).not.toContain(">93</text>")
  })
  it("draws direct labels, exact values and proportional bars without a full plot", () => {
    const { svg, height } = renderChartSvg(chart)
    expect(height).toBe(136)
    expect(svg).toContain(">April</text>")
    expect(svg).toContain(">18</text>")
    expect(svg).toContain('width="257.76"')
    expect(renderChartSvg({ ...chart, labels: ["<tag>", "B"] }).svg).toContain("&lt;tag&gt;")
  })
  it("keeps axes, negative values and longer labels on the standard renderer", () => {
    for (const props of [{ showGrid: true }, { xAxisLabel: "Time" }, { datasets: [{ data: [-1, 3] }] }, { labels: ["A very long category heading", "B"] }]) {
      expect(renderChartSvg({ ...chart, ...props }).height).toBe(380)
    }
  })
  it("keeps the original memo's vertical bars and legible labels in a column", () => {
    const result = renderChartSvg({
      chartType: "bar", labels: ["April", "May (pilot)"], datasets: [{ data: [25, 18] }],
    }, { theme: { compactBars: true } })
    expect(result.height).toBe(170)
    expect(result.svg).toContain(">May (pilot)</text>")
    expect(result.svg).toContain('font-size="15"')
  })
})
