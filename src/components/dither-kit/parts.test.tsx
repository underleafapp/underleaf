import { describe, it, expect, vi } from "vitest"
import { fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { scaleLinear } from "d3-scale"
import {
  ChartContext,
  type ChartContextValue,
  type ChartConfig,
} from "./chart-context"
import { CommonChartContext, type CommonChart } from "./common-context"
import { SeriesContext } from "./series-context"
import { seedOfColor } from "./palette"
import { Grid } from "./grid"
import { XAxis } from "./x-axis"
import { YAxis } from "./y-axis"
import { ReferenceLine } from "./reference-line"
import { Dot, ActiveDot } from "./dot"
import { Area } from "./area"
import { Bar } from "./bar"
import { Legend } from "./legend"
import { Tooltip } from "./tooltip"
import { Sparkline } from "./sparkline"

const DATA = [
  { a: 5, b: 3 },
  { a: 2, b: 4 },
  { a: 8, b: 1 },
]

const CONFIG: ChartConfig = {
  a: { color: "blue", label: "Series A" },
  b: { color: "red", label: "Series B" },
}

function makeChart(overrides: Partial<ChartContextValue> = {}): ChartContextValue {
  const y = scaleLinear().domain([0, 10]).range([300, 0])
  return {
    chartType: "area",
    config: CONFIG,
    configKeys: ["a", "b"],
    data: DATA,
    dataLength: DATA.length,
    stackType: "default",
    margins: { top: 0, right: 0, bottom: 0, left: 0 },
    plot: { width: 400, height: 300 },
    ready: true,
    xCenter: (i: number) => i * 100 + 50,
    bandwidth: 100,
    indexAtX: () => 0,
    barSlot: () => ({ x: 10, width: 40 }),
    y,
    bands: {
      a: [[0, 5], [0, 2], [0, 8]],
      b: [[0, 3], [0, 4], [0, 1]],
    },
    max: 10,
    min: 0,
    selectedDataKey: null,
    selectDataKey: vi.fn(),
    focusDataKey: null,
    setFocusDataKey: vi.fn(),
    hoverIndex: null,
    setHoverIndex: vi.fn(),
    markerIndex: null,
    cursorX: 0,
    setCursorX: vi.fn(),
    isMouseInChart: false,
    setMouseInChart: vi.fn(),
    hovered: false,
    bloom: "off",
    bloomOnHover: false,
    seriesSpecs: {},
    registerSeries: vi.fn(),
    unregisterSeries: vi.fn(),
    animate: false,
    animationDuration: 500,
    revision: 0,
    entranceDone: true,
    markEntranceDone: vi.fn(),
    seedOf: (key: string) => seedOfColor(CONFIG[key]?.color ?? "grey"),
    common: makeCommon(),
    ...overrides,
  }
}

function makeCommon(overrides: Partial<CommonChart> = {}): CommonChart {
  return {
    names: ["a", "b"],
    labelOf: (name: string) => CONFIG[name]?.label ?? name,
    seedOf: (name: string) => seedOfColor(CONFIG[name]?.color ?? "grey"),
    selectedDataKey: null,
    selectDataKey: vi.fn(),
    focusDataKey: null,
    setFocusDataKey: vi.fn(),
    hoverIndex: null,
    heading: (i: number) => `Row ${i}`,
    itemsAt: (i: number) => [
      { name: "a", label: "Series A", value: DATA[i].a, seed: seedOfColor("blue"), dimmed: false },
      { name: "b", label: "Series B", value: DATA[i].b, seed: seedOfColor("red"), dimmed: false },
    ],
    ready: true,
    tooltipLeft: 100,
    tooltipTop: 120,
    ...overrides,
  }
}

function ChartHost({ value, children }: { value: ChartContextValue; children: ReactNode }) {
  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>
}

function CommonHost({ value, children }: { value: CommonChart; children: ReactNode }) {
  return <CommonChartContext.Provider value={value}>{children}</CommonChartContext.Provider>
}

function seriesHost(value: Partial<ChartContextValue> = {}) {
  const ctx = makeChart(value)
  return { ctx, host: (children: ReactNode) => <ChartHost value={ctx}>{children}</ChartHost> }
}

describe("Grid", () => {
  it("renders horizontal lines across the plot", () => {
    const { host } = seriesHost()
    const { container } = render(host(<Grid />))
    expect(container.querySelectorAll("line").length).toBeGreaterThan(0)
  })

  it("renders vertical lines when enabled", () => {
    const { host } = seriesHost()
    const { container } = render(host(<Grid vertical />))
    expect(container.querySelectorAll("line").length).toBeGreaterThan(DATA.length)
  })

  it("returns null before the chart is ready", () => {
    const { host } = seriesHost({ ready: false })
    const { container } = render(host(<Grid />))
    expect(container.querySelector("g")).toBeNull()
  })

  it("throws outside a chart root", () => {
    expect(() => render(<Grid />)).toThrow(/Grid/)
  })
})

describe("XAxis", () => {
  it("renders tick labels for each row", () => {
    const { host } = seriesHost()
    const { container } = render(host(<XAxis />))
    expect(container.querySelectorAll("text").length).toBe(DATA.length)
  })

  it("honors maxTicks by striding over rows", () => {
    const { host } = seriesHost()
    const { container } = render(host(<XAxis maxTicks={2} />))
    expect(container.querySelectorAll("text").length).toBeLessThan(DATA.length)
  })

  it("labels ticks from a dataKey and applies a formatter", () => {
    const { host } = seriesHost()
    const { container } = render(host(<XAxis dataKey="a" tickFormatter={(v) => `#${String(v)}`} />))
    expect(container.textContent).toContain("#5")
  })
})

describe("YAxis", () => {
  it("renders a tick label per tick count", () => {
    const { host } = seriesHost()
    const { container } = render(host(<YAxis />))
    expect(container.querySelectorAll("text").length).toBeGreaterThanOrEqual(4)
  })

  it("applies a tick formatter", () => {
    const { host } = seriesHost()
    const { container } = render(host(<YAxis tickFormatter={(v) => `${v}%`} />))
    expect(container.textContent).toContain("%")
  })
})

describe("ReferenceLine", () => {
  it("renders a horizontal line at the given value", () => {
    const { host } = seriesHost()
    const { container } = render(host(<ReferenceLine y={5} />))
    expect(container.querySelectorAll("line").length).toBe(1)
  })

  it("renders an optional label", () => {
    const { host } = seriesHost()
    const { container } = render(host(<ReferenceLine y={0} label="baseline" />))
    expect(container.textContent).toContain("baseline")
  })

  it("returns null before the chart is ready", () => {
    const { host } = seriesHost({ ready: false })
    const { container } = render(host(<ReferenceLine />))
    expect(container.querySelector("line")).toBeNull()
  })
})

describe("Dot / ActiveDot", () => {
  function wrap(ctx: ChartContextValue, node: ReactNode) {
    return (
      <ChartHost value={ctx}>
        <SeriesContext value={{ dataKey: "a", seed: seedOfColor("blue"), dimmed: false }}>
          {node}
        </SeriesContext>
      </ChartHost>
    )
  }

  it("renders one circle per data point", () => {
    const { ctx } = seriesHost()
    const { container } = render(wrap(ctx, <Dot />))
    expect(container.querySelectorAll("circle").length).toBe(DATA.length)
  })

  it("renders nothing before the chart is ready", () => {
    const { ctx } = seriesHost({ ready: false })
    const { container } = render(wrap(ctx, <Dot />))
    expect(container.querySelectorAll("circle").length).toBe(0)
  })

  it("renders ActiveDot at the hovered index with a halo", () => {
    const { ctx } = seriesHost({ hoverIndex: 1 })
    const { container } = render(wrap(ctx, <ActiveDot />))
    expect(container.querySelectorAll("circle").length).toBe(2)
  })

  it("renders nothing for ActiveDot without a hover index", () => {
    const { ctx } = seriesHost()
    const { container } = render(wrap(ctx, <ActiveDot />))
    expect(container.querySelectorAll("circle").length).toBe(0)
  })

  it("renders nothing for ActiveDot while the entrance is still playing", () => {
    const { ctx } = seriesHost({ hoverIndex: 1, entranceDone: false })
    const { container } = render(wrap(ctx, <ActiveDot />))
    expect(container.querySelectorAll("circle").length).toBe(0)
  })

  it("throws when rendered outside a series", () => {
    const { host } = seriesHost()
    expect(() => render(host(<Dot />))).toThrow(/series/)
  })
})

describe("Area / Line / Bar series parts", () => {
  it("registers the series on mount and unregisters on unmount", () => {
    const { ctx, host } = seriesHost()
    const { unmount } = render(host(<Area dataKey="a" />))
    expect(ctx.registerSeries).toHaveBeenCalledWith(
      expect.objectContaining({ dataKey: "a", kind: "area" }),
    )
    unmount()
    expect(ctx.unregisterSeries).toHaveBeenCalledWith("a")
  })

  it("renders a clickable hit path when isClickable", () => {
    const { host } = seriesHost()
    const { container } = render(host(<Area dataKey="a" isClickable />))
    expect(container.querySelectorAll("path").length).toBe(1)
  })

  it("warns when the dataKey is missing from the config", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { host } = seriesHost()
    render(host(<Area dataKey="nope" />))
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("nope"))
    warnSpy.mockRestore()
  })

  it("renders Bar hit rects when clickable", () => {
    const { host } = seriesHost({ chartType: "bar" })
    const { container } = render(host(<Bar dataKey="a" isClickable />))
    expect(container.querySelectorAll("rect").length).toBe(DATA.length)
  })

  it("returns null for a series with no band", () => {
    const { ctx, host } = seriesHost()
    ctx.bands = {}
    const { container } = render(host(<Area dataKey="a" />))
    expect(container.querySelectorAll("path").length).toBe(0)
  })
})

describe("Legend", () => {
  function renderLegend(overrides: Partial<CommonChart> = {}) {
    const chart = makeCommon(overrides)
    const utils = render(
      <CommonHost value={chart}>
        <Legend isClickable />
      </CommonHost>,
    )
    return { chart, ...utils }
  }

  it("renders a button per series with its label", () => {
    const { getAllByRole } = renderLegend()
    expect(getAllByRole("button")).toHaveLength(2)
    expect(getAllByRole("button")[0]).toHaveTextContent("Series A")
  })

  it("toggles selection on click", () => {
    const { chart, getAllByRole } = renderLegend()
    getAllByRole("button")[0].click()
    expect(chart.selectDataKey).toHaveBeenCalledWith("a")
  })

  it("spotlights a series on pointer enter and clears on leave", () => {
    const { chart, getAllByRole } = renderLegend()
    const btn = getAllByRole("button")[0]
    fireEvent.pointerEnter(btn)
    expect(chart.setFocusDataKey).toHaveBeenCalledWith("a")
    fireEvent.pointerLeave(btn)
    expect(chart.setFocusDataKey).toHaveBeenCalledWith(null)
  })

  it("throws outside a chart root", () => {
    expect(() => render(<Legend />)).toThrow(/chart root/)
  })
})

describe("Tooltip", () => {
  function renderTooltip(overrides: Partial<CommonChart> = {}, formatter?: (v: number, n: string) => string) {
    const chart = makeCommon(overrides)
    const utils = render(
      <CommonHost value={chart}>
        <Tooltip valueFormatter={formatter} />
      </CommonHost>,
    )
    return { chart, ...utils }
  }

  it("shows nothing without a hover index", () => {
    const { queryByText } = renderTooltip()
    expect(queryByText(/Series A/)).not.toBeInTheDocument()
  })

  it("renders the heading and per-series items while hovering", () => {
    const { getByText } = renderTooltip({ hoverIndex: 1 })
    expect(getByText("Row 1")).toBeInTheDocument()
    expect(getByText("Series A")).toBeInTheDocument()
    expect(getByText("Series B")).toBeInTheDocument()
  })

  it("formats values with a custom formatter", () => {
    const { getByText } = renderTooltip({ hoverIndex: 0 }, (v) => `${v.toFixed(1)} units`)
    expect(getByText("5.0 units")).toBeInTheDocument()
  })
})

describe("Sparkline", () => {
  it("renders through AreaChart with a canvas", () => {
    const ctx2d = {
      clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
      fillStyle: "", globalAlpha: 1, scale: vi.fn(), drawImage: vi.fn(),
      fillRect: vi.fn(), rect: vi.fn(), closePath: vi.fn(), save: vi.fn(),
      restore: vi.fn(), setTransform: vi.fn(), clip: vi.fn(),
      stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), strokeStyle: "",
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx2d)
    const { container } = render(<Sparkline data={[1, 2, 3, 4, 5]} color="blue" />)
    expect(container.querySelector("canvas")).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})