import { describe, it, expect, vi, afterEach } from "vitest"
import { render } from "@testing-library/react"
import { BlockLegend } from "./block-legend"
import { PolarRoot } from "./polar-root"

describe("BlockLegend", () => {
  const config = {
    a: { color: "blue" as const, label: "Alpha" },
    b: { color: "red" as const, label: "Beta" },
  }

  it("renders an entry per config key with its label", () => {
    const { getAllByRole } = render(<BlockLegend config={config} />)
    expect(getAllByRole("listitem")).toHaveLength(2)
    expect(getAllByRole("listitem")[0]).toHaveTextContent("Alpha")
    expect(getAllByRole("listitem")[1]).toHaveTextContent("Beta")
  })

  it("shows formatted values when provided", () => {
    const { getByText } = render(<BlockLegend config={config} values={{ a: 0.25 }} />)
    expect(getByText("0.25")).toBeInTheDocument()
  })

  it("applies a custom value formatter", () => {
    const { getByText } = render(
      <BlockLegend config={config} values={{ a: 0.25 }} valueFormatter={(v) => `${Math.round(v * 100)}%`} />,
    )
    expect(getByText("25%")).toBeInTheDocument()
  })

  it("falls back to the key when no label is defined", () => {
    const { getByText } = render(<BlockLegend config={{ x: { color: "green" } }} />)
    expect(getByText("x")).toBeInTheDocument()
  })

  it("applies alignment classes", () => {
    const { container } = render(<BlockLegend config={config} align="end" />)
    expect(container.querySelector("ul")!.className).toContain("justify-end")
  })
})

describe("PolarRoot", () => {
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

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("renders the canvas and container without crashing", () => {
    mockCanvas2d()
    const FakeCanvas = () => <canvas data-testid="polar-canvas" />
    const { container } = render(
      <PolarRoot
        chartType="pie"
        Canvas={FakeCanvas}
        data={[{ name: "A", value: 10 }, { name: "B", value: 20 }]}
        config={{ A: { color: "blue", label: "A" }, B: { color: "red", label: "B" } }}
        dataKey="value"
        nameKey="name"
      >
        <FakeCanvas />
      </PolarRoot>,
    )
    expect(container.querySelector("canvas")).toBeInTheDocument()
  })

  it("accepts a radar chart type", () => {
    mockCanvas2d()
    const FakeCanvas = () => <canvas />
    expect(() =>
      render(
        <PolarRoot
          chartType="radar"
          Canvas={FakeCanvas}
          data={[{ name: "A", value: 10 }]}
          config={{ A: { color: "blue", label: "A" } }}
          dataKey="value"
          nameKey="name"
        >
          <FakeCanvas />
        </PolarRoot>,
      ),
    ).not.toThrow()
  })
})