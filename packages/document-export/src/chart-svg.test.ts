import { describe, expect, it } from "vitest"
import { CHART_TYPES } from "./chart-model"
import { formatChartNumber, niceScale, renderChartSvg } from "./chart-svg"

const base = { labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "A", data: [3, -1, 7] }, { label: "B", data: [2, 4, 1] }] }

describe("shared chart SVG", () => {
  it("renders every chart kind as finite, well-formed SVG", () => {
    for (const chartType of CHART_TYPES) {
      const { svg } = renderChartSvg({ ...base, chartType, title: "T", xAxisLabel: "x", yAxisLabel: "y", datasets: chartType === "scatter" ? [{ label: "S", data: [], points: [[1, 2], [3, 4]] }] : base.datasets })
      expect(svg.startsWith("<svg")).toBe(true)
      expect(svg).not.toMatch(/NaN|Infinity|undefined/)
      expect(svg.match(/<(path|rect|circle|line)\b/g)?.length ?? 0).toBeGreaterThan(2)
    }
  })

  it("escapes every label", () => {
    const { svg } = renderChartSvg({ title: "<script>&", labels: ['a"b'], datasets: [{ label: "</svg>", data: [1] }], showLegend: true })
    expect(svg).not.toContain("<script>")
    expect(svg).not.toContain("</svg><")
    expect(svg).toContain("&lt;script&gt;&amp;")
  })

  it("stacks positive and negative values separately", () => {
    const { svg } = renderChartSvg({ chartType: "stackedBar", labels: ["A"], datasets: [{ data: [5], color: "#111111" }, { data: [-2], color: "#222222" }] })
    expect(svg).toContain('fill="#111111"')
    expect(svg).toContain('fill="#222222"')
  })

  it("chooses round tick steps that include zero for bars", () => {
    expect(niceScale(3, 97, true)).toMatchObject({ min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100] })
    expect(niceScale(-12, 7, true).ticks).toContain(0)
  })

  it("describes the data for screen readers and alt text", () => {
    expect(renderChartSvg({ chartType: "pie", labels: ["x", "y"], datasets: [{ label: "S", data: [1, 3] }] }).description).toBe("pie chart; S: x 1, y 3")
  })
})

describe("formatChartNumber", () => {
  it("writes huge and tiny values in exponent form instead of long digit runs", () => {
    expect(formatChartNumber(1e300)).toBe("1e300")
    expect(formatChartNumber(2.5e-7)).toBe("2.5e-7")
    expect(formatChartNumber(1500)).not.toContain("e")
  })
})

it("keeps the plot's room under a long legend and cuts labels between characters", () => {
  const datasets = Array.from({ length: 40 }, (_, i) => ({ label: `Series number ${i} with a long name`, data: [i, -i] }))
  const { svg, height } = renderChartSvg({ chartType: "line", labels: ["a", "b"], datasets })
  expect(height).toBeGreaterThan(500)
  expect(svg).toContain(`viewBox="0 0 640 ${height}"`)
  const emoji = renderChartSvg({ labels: ["😀".repeat(60)], datasets: [{ data: [1] }] }).svg
  expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
})
