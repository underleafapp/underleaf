import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { LogosCarousel } from "./logos-carousel"

describe("LogosCarousel", () => {
  it("renders logo children", () => {
    render(
      <LogosCarousel>
        <span>Logo1</span>
        <span>Logo2</span>
        <span>Logo3</span>
      </LogosCarousel>,
    )
    expect(screen.getByText("Logo1")).toBeInTheDocument()
    expect(screen.getByText("Logo2")).toBeInTheDocument()
    expect(screen.getByText("Logo3")).toBeInTheDocument()
  })

  it("renders with custom column count", () => {
    const { container } = render(
      <LogosCarousel columnCount={2}>
        <span>A</span>
        <span>B</span>
        <span>C</span>
        <span>D</span>
      </LogosCarousel>,
    )
    const columns = container.querySelectorAll("[data-slot='logos-carousel-column']")
    expect(columns.length).toBe(2)
  })

  it("renders with default column count", () => {
    const { container } = render(
      <LogosCarousel>
        <span>X</span>
        <span>Y</span>
        <span>Z</span>
        <span>W</span>
      </LogosCarousel>,
    )
    const columns = container.querySelectorAll("[data-slot='logos-carousel-column']")
    expect(columns.length).toBe(4)
  })
})
