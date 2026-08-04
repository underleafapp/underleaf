import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import {
  PolarChartContext,
  type PolarChartContextValue,
  usePolarChart,
  usePolarPart,
  usePolarController,
} from "./polar-context"
import type { DitherColor } from "./palette"

const CONFIG: Record<string, { color: DitherColor }> = {
  a: { color: "blue" },
  b: { color: "red" },
}

const RADAR_DATA = [
  { a: 5, b: 3 },
  { a: 2, b: 4 },
]

type PolarArgs = Parameters<typeof usePolarController>[0]

function polarHarness(chartType: "pie" | "radar", overrides: Partial<PolarArgs> = {}) {
  return usePolarController({
    chartType,
    data: RADAR_DATA,
    config: CONFIG,
    dataKey: "value",
    nameKey: "name",
    innerRadiusRatio: 0.6,
    dimensions: { width: 410, height: 310 },
    margins: { top: 5, right: 5, bottom: 5, left: 5 },
    ...overrides,
  })
}

function Provider({ value, children }: { value: PolarChartContextValue; children: ReactNode }) {
  return <PolarChartContext.Provider value={value}>{children}</PolarChartContext.Provider>
}

describe("boundary guards", () => {
  it("usePolarChart throws outside a polar chart root", () => {
    expect(() => renderHook(() => usePolarChart())).toThrow(
      "Polar chart parts must be used within a polar chart root."
    )
  })

  it("usePolarPart names the required root when there is no context", () => {
    expect(() => renderHook(() => usePolarPart("Pie", "pie"))).toThrow(
      "<Pie /> must be used within <PieChart />."
    )
  })

  it("rejects a polar part composed under the wrong chart type", () => {
    const { result: provider } = renderHook(() => polarHarness("pie"))
    expect(() =>
      renderHook(() => usePolarPart("Radar", "radar"), {
        wrapper: ({ children }) => (
          <Provider value={provider.current}>{children}</Provider>
        ),
      }),
    ).toThrow(
      "<Radar /> is not valid inside <PieChart /> — it belongs in <RadarChart />."
    )
  })

  it("accepts a polar part whose kind matches", () => {
    const { result: provider } = renderHook(() => polarHarness("pie"))
    const { result } = renderHook(() => usePolarPart("Pie", "pie"), {
      wrapper: ({ children }) => (
        <Provider value={provider.current}>{children}</Provider>
      ),
    })
    expect(result.current.chartType).toBe("pie")
  })
})

describe("usePolarController — geometry", () => {
  it("builds pie radii from the smaller plot dimension", () => {
    const { result } = renderHook(() =>
      polarHarness("pie", {
        data: [
          { name: "A", value: 5 },
          { name: "B", value: 3 },
        ],
      }),
    )
    const { outerRadius, innerRadius, center, plot, ready } = result.current
    expect(ready).toBe(true)
    expect(plot).toEqual({ width: 400, height: 300 })
    expect(center).toEqual({ x: 200, y: 150 })
    expect(outerRadius).toBe(144) // min(400, 300) / 2 - pie pad (6)
    expect(innerRadius).toBeCloseTo(144 * 0.6, 6)
  })

  it("keeps the radar inner radius at zero with a larger pad", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    expect(result.current.innerRadius).toBe(0)
    expect(result.current.outerRadius).toBe(130) // min(400, 300) / 2 - radar pad (20)
  })

  it("is not ready at zero dimensions", () => {
    const { result } = renderHook(() =>
      polarHarness("radar", { dimensions: { width: 0, height: 0 } }),
    )
    expect(result.current.ready).toBe(false)
    expect(result.current.outerRadius).toBe(0)
  })

  it("exposes computed pie slices in pie mode", () => {
    const { result } = renderHook(() =>
      polarHarness("pie", {
        data: [
          { name: "A", value: 5 },
          { name: "B", value: 3 },
        ],
      }),
    )
    expect(result.current.pie).not.toBeNull()
    expect(result.current.pie?.map((s) => s.name)).toEqual(["A", "B"])
  })

  it("falls back to a unit max for all-zero radar data", () => {
    const { result } = renderHook(() =>
      polarHarness("radar", { data: [{ a: 0, b: 0 }] }),
    )
    expect(result.current.radar?.max).toBe(1)
  })
})

describe("usePolarController — variants", () => {
  it("defaults to gradient", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    expect(result.current.variantOf("a")).toBe("gradient")
  })

  it("applies a pie-wide/starbase variant to every key", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    act(() => result.current.registerVariant("*", "hatched"))
    expect(result.current.variantOf("a")).toBe("hatched")
    expect(result.current.variantOf("b")).toBe("hatched")
  })

  it("lets a per-key variant win over the starbase one", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    act(() => result.current.registerVariant("*", "hatched"))
    act(() => result.current.registerVariant("a", "dotted"))
    expect(result.current.variantOf("a")).toBe("dotted")
    expect(result.current.variantOf("b")).toBe("hatched")
  })

  it("reverts to the starbase variant when a per-key one is unregistered", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    act(() => result.current.registerVariant("*", "hatched"))
    act(() => result.current.registerVariant("a", "dotted"))
    act(() => result.current.unregisterVariant("a"))
    expect(result.current.variantOf("a")).toBe("hatched")
  })

  it("ignores unregistering an unknown variant", () => {
    const { result } = renderHook(() => polarHarness("radar"))
    act(() => result.current.registerVariant("*", "hatched"))
    act(() => result.current.unregisterVariant("nope"))
    expect(result.current.variantOf("a")).toBe("hatched")
  })
})