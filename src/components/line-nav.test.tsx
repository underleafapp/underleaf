import { describe, it, expect, vi, beforeAll, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { LineNav, type LineNavItem } from "./line-nav"

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(cleanup)

const items: LineNavItem[] = [
  { title: "Overview", href: "#overview" },
  { title: "Details", href: "#details" },
  { title: "Support", href: "#support" },
]

describe("LineNav", () => {
  it("renders every item with its title and href", () => {
    render(<LineNav items={items} />)
    for (const item of items) {
      const link = screen.getByText(item.title).closest("a")
      expect(link).toBeDefined()
      expect(link?.getAttribute("href")).toBe(item.href)
    }
  })

  it("marks the active item with aria-current", () => {
    render(<LineNav items={items} activeHref="#details" />)
    const active = screen.getByText("Details").closest("a")
    expect(active?.getAttribute("aria-current")).toBe("page")
    expect(screen.getByText("Overview").closest("a")?.getAttribute("aria-current")).toBeNull()
  })

  it("does not mark any item active without an activeHref", () => {
    render(<LineNav items={items} />)
    for (const item of items) {
      expect(screen.getByText(item.title).closest("a")?.getAttribute("aria-current")).toBeNull()
    }
  })

  it("scrolls the active item into view by default", () => {
    render(<LineNav items={items} activeHref="#details" />)
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it("does not scroll the active item when scrollActiveIntoView is false", () => {
    vi.clearAllMocks()
    render(<LineNav items={items} activeHref="#details" scrollActiveIntoView={false} />)
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })

  it("calls onItemClick with the item and event", () => {
    const onItemClick = vi.fn()
    render(<LineNav items={items} onItemClick={onItemClick} />)
    fireEvent.click(screen.getByText("Support").closest("a")!)
    expect(onItemClick).toHaveBeenCalledTimes(1)
    expect(onItemClick.mock.calls[0][0]).toEqual({ title: "Support", href: "#support" })
    expect(onItemClick.mock.calls[0][1].type).toBe("click")
  })

  it("renders separator lines between items", () => {
    const { container } = render(<LineNav items={items} />)
    expect(container.querySelectorAll("nav > span").length).toBeGreaterThan(0)
  })

  it("applies the className to the nav", () => {
    const { container } = render(<LineNav items={items} className="custom-class" />)
    expect(container.querySelector("nav")?.className).toContain("custom-class")
  })
})
