import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { FluidGradientText } from "./fluid-gradient-text"

describe("FluidGradientText", () => {
  it("renders the given text inside SVG", () => {
    render(<FluidGradientText text="Hello Gradient" />)
    const elements = screen.getAllByText("Hello Gradient")
    expect(elements).toHaveLength(2)
  })

  it("renders with custom viewBox dimensions", () => {
    const { container } = render(<FluidGradientText text="Big" svgViewBoxWidth={800} svgViewBoxHeight={200} />)
    const svg = container.querySelector("svg")
    expect(svg!.getAttribute("viewBox")).toBe("0 0 800 200")
  })

  it("renders with default viewBox dimensions", () => {
    const { container } = render(<FluidGradientText text="Default" />)
    const svg = container.querySelector("svg")
    expect(svg!.getAttribute("viewBox")).toBe("0 0 1200 300")
  })
})
