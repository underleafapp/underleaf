import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { SidebarResizer } from "./sidebar-resizer"

describe("SidebarResizer", () => {
  it("renders with default aria-label and vertical separator role", () => {
    const onWidthChange = vi.fn()
    render(<SidebarResizer onWidthChange={onWidthChange} />)

    const separator = screen.getByRole("separator", { name: "Resize sidebar" })
    expect(separator).toBeInTheDocument()
    expect(separator).toHaveAttribute("aria-orientation", "vertical")
  })

  it("renders with custom aria-label", () => {
    const onWidthChange = vi.fn()
    render(<SidebarResizer onWidthChange={onWidthChange} ariaLabel="Resize workspace panel" />)

    expect(screen.getByRole("separator", { name: "Resize workspace panel" })).toBeInTheDocument()
  })

  it("handles dragging with side='left' to increase width when moving left", () => {
    const onWidthChange = vi.fn()
    const { container } = render(
      <div style={{ width: "500px" }}>
        <SidebarResizer
          side="left"
          onWidthChange={onWidthChange}
          minWidth={300}
          maxWidth={800}
          defaultWidth={500}
        />
      </div>,
    )

    const parent = container.firstChild as HTMLElement
    vi.spyOn(parent, "getBoundingClientRect").mockReturnValue({
      width: 500,
      left: 500,
      right: 1000,
      top: 0,
      bottom: 800,
      height: 800,
      x: 500,
      y: 0,
      toJSON: () => {},
    })

    const separator = screen.getByRole("separator")

    // Pointer down at X=500
    fireEvent.pointerDown(separator, { clientX: 500, button: 0, pointerId: 1 })

    // Move pointer left to X=400 (deltaX = 500 - 400 = +100 -> width = 600)
    fireEvent.pointerMove(separator, { clientX: 400, pointerId: 1 })

    expect(onWidthChange).toHaveBeenCalledWith(600)

    // Move pointer right to X=650 (deltaX = 500 - 650 = -150 -> width = 350)
    fireEvent.pointerMove(separator, { clientX: 650, pointerId: 1 })

    expect(onWidthChange).toHaveBeenCalledWith(350)

    fireEvent.pointerUp(separator, { pointerId: 1 })
  })

  it("resets to defaultWidth on double click", () => {
    const onWidthChange = vi.fn()
    render(
      <SidebarResizer
        onWidthChange={onWidthChange}
        defaultWidth={512}
      />,
    )

    const separator = screen.getByRole("separator")
    fireEvent.doubleClick(separator)

    expect(onWidthChange).toHaveBeenCalledWith(512)
  })

  it("evaluates functional maxWidth dynamically", () => {
    const onWidthChange = vi.fn()
    const getMaxWidth = vi.fn().mockReturnValue(700)

    const { container } = render(
      <div style={{ width: "500px" }}>
        <SidebarResizer
          side="left"
          onWidthChange={onWidthChange}
          minWidth={300}
          maxWidth={getMaxWidth}
          defaultWidth={500}
        />
      </div>,
    )

    const parent = container.firstChild as HTMLElement
    vi.spyOn(parent, "getBoundingClientRect").mockReturnValue({
      width: 500,
      left: 500,
      right: 1000,
      top: 0,
      bottom: 800,
      height: 800,
      x: 500,
      y: 0,
      toJSON: () => {},
    })

    const separator = screen.getByRole("separator")
    fireEvent.pointerDown(separator, { clientX: 500, button: 0, pointerId: 1 })
    fireEvent.pointerMove(separator, { clientX: 100, pointerId: 1 })

    expect(getMaxWidth).toHaveBeenCalled()
    fireEvent.pointerUp(separator, { pointerId: 1 })
  })
})
