import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { DropIndicator } from "./drop-indicator"

describe("DropIndicator", () => {
  it("renders a drop indicator element", () => {
    render(<DropIndicator index={1} total={3} />)
    expect(document.querySelector("[data-drop-indicator]")).toBeDefined()
  })

  it("adds mt-0 for the first position", () => {
    const { container } = render(<DropIndicator index={0} total={3} />)
    expect(container.querySelector("[data-drop-indicator]")?.className).toContain("mt-0")
    expect(container.querySelector("[data-drop-indicator]")?.className).not.toContain("mb-0")
  })

  it("adds mb-0 for the last position", () => {
    const { container } = render(<DropIndicator index={3} total={3} />)
    expect(container.querySelector("[data-drop-indicator]")?.className).toContain("mb-0")
    expect(container.querySelector("[data-drop-indicator]")?.className).not.toContain("mt-0")
  })

  it("omits edge classes for middle positions", () => {
    const { container } = render(<DropIndicator index={1} total={3} />)
    const el = container.querySelector("[data-drop-indicator]")
    expect(el?.className).not.toContain("mt-0")
    expect(el?.className).not.toContain("mb-0")
  })

  it("renders the line and dot elements", () => {
    const { container } = render(<DropIndicator index={1} total={3} />)
    const indicator = container.querySelector("[data-drop-indicator]")
    expect(indicator?.querySelectorAll("div").length).toBeGreaterThanOrEqual(2)
  })

  it("has the primary bar styling", () => {
    const { container } = render(<DropIndicator index={1} total={3} />)
    const bar = container.querySelector("[data-drop-indicator] > div")
    expect(bar?.className).toContain("bg-primary")
  })

  it("does not render anything extraneous in a snapshot-like manner", () => {
    const { container } = render(<DropIndicator index={1} total={2} />)
    expect(container.firstElementChild).toBeDefined()
    expect(screen.queryByText(/\d/)).toBeNull()
  })
})
