import { describe, it, expect, vi, afterEach } from "vitest"
import { render } from "@testing-library/react"
import { AreaChart } from "./area-chart"
import { BarChart } from "./bar-chart"
import { Area } from "./area"
import { Bar } from "./bar"
import { Grid } from "./grid"
import { XAxis } from "./x-axis"
import { YAxis } from "./y-axis"
import { Sparkline } from "./sparkline"
import { LineChart } from "./area-chart"

const DATA = [
  { a: 5, b: 3 },
  { a: 2, b: 4 },
  { a: 8, b: 1 },
]

const CONFIG = {
  a: { color: "blue" as const, label: "A" },
  b: { color: "red" as const, label: "B" },
}

function mockCanvas2d() {
  const props: Record<string, unknown> = {}
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, prop) => {
      if (typeof prop === "symbol") return undefined
      if (prop in props) return props[prop]
      if (prop === "canvas") return null
      return () => undefined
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
  if (frames <= 2) cb(frames * 16)
  return frames
})
vi.stubGlobal("cancelAnimationFrame", vi.fn())

afterEach(() => {
  vi.restoreAllMocks()
  frames = 0
})

describe("AreaChart / BarChart roots", () => {
  it("AreaChart composes a canvas with grid and axes", () => {
    mockCanvas2d()
    const { container } = render(
      <AreaChart data={DATA} config={CONFIG} interactive={false}>
        <Area dataKey="a" />
        <Grid />
        <XAxis />
        <YAxis />
      </AreaChart>,
    )
    expect(container.querySelector("canvas")).toBeInTheDocument()
  })

  it("BarChart composes bar series", () => {
    mockCanvas2d()
    const { container } = render(
      <BarChart data={DATA} config={CONFIG} interactive={false}>
        <Bar dataKey="a" />
      </BarChart>,
    )
    expect(container.querySelector("canvas")).toBeInTheDocument()
  })

  it("LineChart renders with a line series", () => {
    mockCanvas2d()
    const { container } = render(
      <LineChart data={DATA} config={CONFIG} interactive={false}>
        <Area dataKey="a" />
      </LineChart>,
    )
    expect(container.querySelector("canvas")).toBeInTheDocument()
  })

  it("renders with empty data", () => {
    mockCanvas2d()
    expect(() =>
      render(
        <AreaChart data={[]} config={CONFIG} interactive={false}>
          <Area dataKey="a" />
        </AreaChart>,
      ),
    ).not.toThrow()
  })

  it("Sparkline renders without crashing", () => {
    mockCanvas2d()
    const { container } = render(<Sparkline data={[1, 2, 3, 4, 5]} color="blue" />)
    expect(container.querySelector("canvas")).toBeInTheDocument()
  })
})