import { describe, it, expect, vi, beforeAll, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react"
import { TOCMinimap, type TOCItemType } from "./toc-minimap"

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(cleanup)

const items: TOCItemType[] = [
  { title: "Installation", url: "#installation", depth: 2 },
  { title: "Usage", url: "#usage", depth: 2 },
  { title: "API reference", url: "#api-reference", depth: 2 },
  { title: "TOCMinimap", url: "#tocminimap", depth: 3 },
  { title: "TOCItemType", url: "#tocitemtype", depth: 3 },
  { title: "References", url: "#references", depth: 2 },
]

describe("TOCMinimap", () => {
  it("renders depth indicators for each item", () => {
    const { container } = render(<TOCMinimap items={items} />)
    const indicators = container.querySelectorAll("[data-depth]")
    expect(indicators.length).toBe(items.length)
    expect(indicators[0].getAttribute("data-depth")).toBe("2")
    expect(indicators[3].getAttribute("data-depth")).toBe("3")
  })

  it("marks the active heading appropriately", () => {
    const { container } = render(
      <TOCMinimap items={items} activeHeading="#api-reference" />
    )
    const active = container.querySelector('[data-active="true"]')
    expect(active).toBeDefined()
    expect(active?.getAttribute("data-depth")).toBe("2")
  })

  it("returns null if items array is empty", () => {
    const { container } = render(<TOCMinimap items={[]} />)
    expect(container.firstChild).toBeNull()
  })

  it("reveals hover card and calls onItemClick when an item is clicked", async () => {
    const onItemClick = vi.fn()
    render(<TOCMinimap items={items} onItemClick={onItemClick} />)
    const trigger = screen.getByTestId("toc-minimap-trigger")
    
    act(() => {
      fireEvent.pointerEnter(trigger)
      fireEvent.mouseEnter(trigger)
    })

    const link = await screen.findByText("Usage")
    fireEvent.click(link)
    expect(onItemClick).toHaveBeenCalledTimes(1)
    expect(onItemClick.mock.calls[0][0]).toEqual({
      title: "Usage",
      url: "#usage",
      depth: 2,
    })
  })

  it("scrolls into view using scrollToHeading when clicked without onItemClick", async () => {
    vi.clearAllMocks()
    const targetDiv = document.createElement("div")
    targetDiv.id = "usage"
    document.body.appendChild(targetDiv)

    render(<TOCMinimap items={items} />)
    const trigger = screen.getByTestId("toc-minimap-trigger")

    act(() => {
      fireEvent.pointerEnter(trigger)
      fireEvent.mouseEnter(trigger)
    })

    const link = await screen.findByText("Usage")
    fireEvent.click(link)

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    document.body.removeChild(targetDiv)
  })

  it("applies className to the container", () => {
    const { container } = render(
      <TOCMinimap items={items} className="custom-minimap-class" />
    )
    expect(container.firstElementChild?.className).toContain("custom-minimap-class")
  })

  it("virtualizes large TOCs while keeping the complete scroll range", async () => {
    const largeItems = Array.from({ length: 500 }, (_, index) => ({
      title: `Block ${index + 1}`,
      url: `#block-${index + 1}`,
      depth: index % 4 === 0 ? 2 : 3,
    }))
    render(<TOCMinimap items={largeItems} />)
    const trigger = screen.getByTestId("toc-minimap-trigger")

    act(() => {
      fireEvent.pointerEnter(trigger)
      fireEvent.mouseEnter(trigger)
    })

    const virtualList = await screen.findByTestId("toc-virtual-list")
    expect(virtualList).toHaveAttribute("data-item-count", "500")
    expect(virtualList.querySelectorAll("a").length).toBeLessThan(500)

    const viewport = screen.getByTestId("toc-list-viewport")
    Object.defineProperty(viewport, "scrollTop", { configurable: true, value: 19_500, writable: true })
    fireEvent.scroll(viewport)

    expect(await screen.findByText("Block 500")).toBeDefined()
  })
})
