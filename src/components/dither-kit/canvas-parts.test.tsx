import { describe, it, expect, vi, afterEach } from "vitest"
import { render } from "@testing-library/react"
import { scaleLinear } from "d3-scale"
import {
  ChartContext,
  type ChartContextValue,
  type ChartConfig,
} from "./chart-context"
import { CartesianCanvas } from "./cartesian-canvas"
import { BarCanvas } from "./bar-canvas"
import { seedOfColor } from "./palette"

const DATA = [
  { a: 5, b: 3 },
  { a: 2, b: 4 },
  { a: 8, b: 1 },
  { a: 4, b: 7 },
]

const CONFIG: ChartConfig = {
  a: { color: "blue", label: "A" },
  b: { color: "red", label: "B" },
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
      a: DATA.map((d) => [0, d.a] as [number, number]),
      b: DATA.map((d) => [0, d.b] as [number, number]),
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
    seriesSpecs: {
      a: { dataKey: "a", kind: "area", variant: "gradient", strokeVariant: "solid" },
      b: { dataKey: "b", kind: "area", variant: "gradient", strokeVariant: "solid" },
    },
    registerSeries: vi.fn(),
    unregisterSeries: vi.fn(),
    animate: false,
    animationDuration: 500,
    revision: 0,
    entranceDone: true,
    markEntranceDone: vi.fn(),
    seedOf: (key: string) => seedOfColor(CONFIG[key]?.color ?? "grey"),
    common: {} as never,
    ...overrides,
  }
}

const recordedCalls: string[] = []

function mockCanvas2d() {
  const props: Record<string, unknown> = {}
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) => {
      if (typeof prop === "symbol") return undefined
      if (prop in props) return props[prop]
      if (prop === "canvas") return null
      return (..._args: unknown[]) => {
        recordedCalls.push(String(prop))
        return undefined
      }
    },
    set: (_t, prop, value) => {
      props[String(prop)] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
  return ctx
}

let frames = 0
vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
  frames += 1
  if (frames <= 3) cb(frames * 16)
  return frames
})
vi.stubGlobal("cancelAnimationFrame", vi.fn())

afterEach(() => {
  vi.restoreAllMocks()
  recordedCalls.length = 0
  frames = 0
})

describe("CartesianCanvas", () => {
  it("paints a dither fill once the chart is ready", () => {
    mockCanvas2d()
    const ctx = makeChart()
    render(
      <ChartContext.Provider value={ctx}>
        <CartesianCanvas />
      </ChartContext.Provider>,
    )
    expect(recordedCalls.length).toBeGreaterThan(0)
  })

  it("renders two canvas layers", () => {
    mockCanvas2d()
    const ctx = makeChart()
    const { container } = render(
      <ChartContext.Provider value={ctx}>
        <CartesianCanvas />
      </ChartContext.Provider>,
    )
    expect(container.querySelectorAll("canvas").length).toBe(2)
  })

  it("survives without a 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    const ctx = makeChart()
    expect(() =>
      render(
        <ChartContext.Provider value={ctx}>
          <CartesianCanvas />
        </ChartContext.Provider>,
      ),
    ).not.toThrow()
  })
})

describe("BarCanvas", () => {
  it("paints bar columns once ready", () => {
    mockCanvas2d()
    const ctx = makeChart({ chartType: "bar" })
    render(
      <ChartContext.Provider value={ctx}>
        <BarCanvas />
      </ChartContext.Provider>,
    )
    expect(recordedCalls.length).toBeGreaterThan(0)
  })

  it("renders crisp and bloom canvases", () => {
    mockCanvas2d()
    const ctx = makeChart({ chartType: "bar" })
    const { container } = render(
      <ChartContext.Provider value={ctx}>
        <BarCanvas />
      </ChartContext.Provider>,
    )
    expect(container.querySelectorAll("canvas").length).toBe(2)
  })
})