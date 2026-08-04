import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import {
  ChartContext,
  type ChartContextValue,
  useChart,
  useChartPart,
  useChartController,
  useRevision,
} from "./chart-context"
import type { DitherColor } from "./palette"

const CONFIG: Record<string, { color: DitherColor }> = {
  a: { color: "blue" },
  b: { color: "red" },
  c: { color: "green" },
}

const DATA = [
  { a: 5, b: 3, c: 1 },
  { a: 2, b: 4, c: 6 },
  { a: 8, b: 1, c: 3 },
  { a: 4, b: 7, c: 2 },
]

type ControllerArgs = Parameters<typeof useChartController>[0]

function controllerHarness(chartType: "area" | "bar", overrides: Partial<ControllerArgs> = {}) {
  return useChartController({
    chartType,
    data: DATA,
    config: CONFIG,
    stackType: "default",
    dimensions: { width: 410, height: 310 },
    margins: { top: 5, right: 5, bottom: 5, left: 5 },
    ...overrides,
  })
}

function Provider({ value, children }: { value: ChartContextValue; children: ReactNode }) {
  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>
}

describe("useRevision", () => {
  it("bumps only when the data identity or replay token changes", () => {
    const data1 = { x: 1 }
    const { result, rerender } = renderHook(
      ({ data, token }: { data: unknown; token: number }) => useRevision(data, token),
      { initialProps: { data: data1, token: 0 } },
    )
    expect(result.current).toBe(0)

    rerender({ data: data1, token: 0 })
    expect(result.current).toBe(0)

    const data2 = { x: 2 }
    rerender({ data: data2, token: 0 })
    expect(result.current).toBe(1)

    rerender({ data: data2, token: 1 })
    expect(result.current).toBe(2)

    rerender({ data: data2, token: 1 })
    expect(result.current).toBe(2)
  })
})

describe("boundary guards", () => {
  it("useChart throws outside a chart root", () => {
    expect(() => renderHook(() => useChart())).toThrow(
      "Chart parts must be used within a chart root (e.g. <AreaChart />)."
    )
  })

  it("useChartPart throws outside any root with the generic message", () => {
    expect(() => renderHook(() => useChartPart("Grid"))).toThrow(
      "<Grid /> must be used within a chart root."
    )
  })

  it("useChartPart names the required root when a kind is given", () => {
    expect(() => renderHook(() => useChartPart("Bar", "bar"))).toThrow(
      "<Bar /> must be used within <BarChart />."
    )
  })

  it("useChartPart with an array kind uses the first root in the message", () => {
    expect(() => renderHook(() => useChartPart("Part", ["area", "bar"]))).toThrow(
      "<Part /> must be used within <AreaChart />."
    )
  })

  it("rejects a part composed under the wrong chart root", () => {
    const { result: provider } = renderHook(() => controllerHarness("area"))
    expect(() =>
      renderHook(() => useChartPart("Bar", "bar"), {
        wrapper: ({ children }) => (
          <Provider value={provider.current}>{children}</Provider>
        ),
      }),
    ).toThrow(
      "<Bar /> is not valid inside <AreaChart /> — it belongs in <BarChart />."
    )
  })

  it("rejects a part whose kind is not in the allowed array", () => {
    const { result: provider } = renderHook(() => controllerHarness("line" as never))
    expect(() =>
      renderHook(() => useChartPart("Part", ["area", "bar"]), {
        wrapper: ({ children }) => (
          <Provider value={provider.current}>{children}</Provider>
        ),
      }),
    ).toThrow(
      "<Part /> is not valid inside <LineChart /> — it belongs in <AreaChart /> or <BarChart />."
    )
  })

  it("accepts a part when one of its allowed kinds matches", () => {
    const { result: provider } = renderHook(() => controllerHarness("area"))
    const { result } = renderHook(() => useChartPart("Part", ["bar", "area"]), {
      wrapper: ({ children }) => (
        <Provider value={provider.current}>{children}</Provider>
      ),
    })
    expect(result.current.chartType).toBe("area")
  })
})

describe("useChartController — readiness and plot", () => {
  it("is ready once dimensions exceed the margins", () => {
    const { result } = renderHook(() => controllerHarness("bar"))
    expect(result.current.ready).toBe(true)
    expect(result.current.plot).toEqual({ width: 400, height: 300 })
  })

  it("is not ready at zero dimensions", () => {
    const { result } = renderHook(() =>
      controllerHarness("bar", { dimensions: { width: 0, height: 0 } }),
    )
    expect(result.current.ready).toBe(false)
    expect(result.current.plot).toEqual({ width: 0, height: 0 })
  })

  it("selectDataKey updates selection and fires the callback", () => {
    const onSelectionChange = vi.fn()
    const { result } = renderHook(() => controllerHarness("bar", { onSelectionChange }))
    expect(result.current.selectedDataKey).toBeNull()

    act(() => result.current.selectDataKey("a"))
    expect(result.current.selectedDataKey).toBe("a")
    expect(onSelectionChange).toHaveBeenCalledWith("a")

    act(() => result.current.selectDataKey(null))
    expect(result.current.selectedDataKey).toBeNull()
    expect(onSelectionChange).toHaveBeenLastCalledWith(null)
  })
})

describe("useChartController — bar geometry", () => {
  it("produces a positive bandwidth and strictly increasing centers", () => {
    const { result } = renderHook(() => controllerHarness("bar"))
    const { bandwidth, xCenter, plot } = result.current
    expect(bandwidth).toBeGreaterThan(0)

    const centers = [0, 1, 2, 3].map((i) => xCenter(i))
    for (let i = 1; i < centers.length; i++) {
      expect(centers[i]).toBeGreaterThan(centers[i - 1])
    }
    for (const center of centers) {
      expect(center).toBeGreaterThanOrEqual(0)
      expect(center).toBeLessThanOrEqual(plot.width)
    }
  })

  it("maps pointer pixels to band indices", () => {
    const { result } = renderHook(() => controllerHarness("bar"))
    expect(result.current.indexAtX(-5)).toBe(0)
    expect(result.current.indexAtX(200)).toBe(2)
    expect(result.current.indexAtX(999)).toBe(3)
  })

  it("splits grouped bars into non-overlapping slots", () => {
    const { result } = renderHook(() => controllerHarness("bar"))
    const { barSlot, bandwidth, xCenter } = result.current
    const slot = bandwidth / 3
    const [s0, s1, s2] = [0, 1, 2].map((si) => barSlot(1, si, 3))

    expect(s0.width).toBeCloseTo(slot * 0.84, 6)
    expect(s0.x).toBeGreaterThanOrEqual(xCenter(1) - bandwidth / 2)
    expect(s0.x + s0.width).toBeLessThan(s1.x)
    expect(s1.x + s1.width).toBeLessThan(s2.x)
    expect(s2.x + s2.width).toBeLessThanOrEqual(xCenter(1) + bandwidth / 2)
  })

  it("centers stacked bars on the category with a fixed fill", () => {
    const { result } = renderHook(() => controllerHarness("bar", { stackType: "stacked" }))
    const { barSlot, bandwidth, xCenter } = result.current
    const slot = barSlot(2, 1, 3)
    expect(slot.width).toBeCloseTo(bandwidth * 0.9, 6)
    expect(slot.x + slot.width / 2).toBeCloseTo(xCenter(2), 6)
  })
})

describe("useChartController — area geometry", () => {
  it("has no band width and spreads point centers across the plot", () => {
    const { result } = renderHook(() => controllerHarness("area"))
    const { bandwidth, xCenter, plot } = result.current
    expect(bandwidth).toBe(0)
    expect(xCenter(0)).toBe(0)
    expect(xCenter(3)).toBe(plot.width)
  })

  it("maps pointer pixels to the nearest row", () => {
    const { result } = renderHook(() => controllerHarness("area"))
    expect(result.current.indexAtX(1)).toBe(0)
    expect(result.current.indexAtX(200)).toBe(2)
    expect(result.current.indexAtX(399)).toBe(3)
  })
})
