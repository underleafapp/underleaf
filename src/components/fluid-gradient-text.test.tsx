import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { FluidGradientText } from "./fluid-gradient-text"

describe("FluidGradientText", () => {
  it("renders the given text inside SVG", () => {
    render(<FluidGradientText text="Hello Gradient" />)
    const elements = screen.getAllByText("Hello Gradient")
    expect(elements).toHaveLength(2)
  })

})
