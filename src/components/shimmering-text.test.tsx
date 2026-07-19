import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { ShimmeringText } from "./shimmering-text"

describe("ShimmeringText", () => {
  it("renders the given text", () => {
    render(<ShimmeringText text="Hello World" />)
    expect(screen.getByText("Hello World")).toBeInTheDocument()
  })

  it("renders without crashing with empty text", () => {
    const { container } = render(<ShimmeringText text="" />)
    expect(container.firstChild).toBeInTheDocument()
  })
})
