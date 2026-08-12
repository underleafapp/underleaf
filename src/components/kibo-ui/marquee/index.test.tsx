import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { Marquee, MarqueeContent, MarqueeFade } from "./index"

describe("kibo-ui marquee", () => {
  it("renders the marquee container with children", () => {
    render(<Marquee>Hello marquee</Marquee>)
    expect(screen.getByText("Hello marquee")).toBeInTheDocument()
  })

  it("renders marquee content through the fast-marquee wrapper", () => {
    const { container } = render(
      <MarqueeContent>
        <span>Item A</span>
        <span>Item B</span>
      </MarqueeContent>,
    )
    expect(screen.getAllByText("Item A").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("Item B").length).toBeGreaterThanOrEqual(1)
    expect(container.querySelector("div")).toBeInTheDocument()
  })

  it("renders a fade overlay for both sides", () => {
    const { container } = render(
      <div>
        <MarqueeFade side="left" />
        <MarqueeFade side="right" />
      </div>,
    )
    const fades = container.querySelectorAll("[data-side]")
    expect(fades.length).toBeGreaterThanOrEqual(2)
  })
})