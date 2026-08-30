import { describe, it, expect, vi, beforeAll, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react"
import { extractBlockNavItems, extractHeadingIds, scrollToBlock, EditorBlocksNav } from "./editor-blocks-nav"
import type { PlateEditor } from "platejs/react"

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(cleanup)

describe("extractBlockNavItems", () => {
  it("returns empty array for non-array inputs", () => {
    expect(extractBlockNavItems(null)).toEqual([])
    expect(extractBlockNavItems(undefined)).toEqual([])
    expect(extractBlockNavItems({})).toEqual([])
  })

  it("extracts headings correctly", () => {
    const nodes = [
      { id: "h1-1", type: "h1", children: [{ text: "Main Introduction" }] },
      { id: "h2-1", type: "h2", children: [{ text: "Background & Details" }] },
      { id: "h3-1", type: "h3", children: [{ text: "Sub-section" }] },
      { id: "h4-1", type: "h4", children: [{ text: "Level 4" }] },
    ]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([
      { title: "Main Introduction", url: "#h1-1", depth: 2 },
      { title: "Background & Details", url: "#h2-1", depth: 2 },
      { title: "Sub-section", url: "#h3-1", depth: 3 },
      { title: "Level 4", url: "#h4-1", depth: 4 },
    ])
  })

  it("handles empty heading titles with fallbacks", () => {
    const nodes = [
      { id: "h1-empty", type: "h1", children: [{ text: "" }] },
      { id: "h2-empty", type: "h2", children: [{ text: "   " }] },
    ]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([
      { title: "Heading 1", url: "#h1-empty", depth: 2 },
      { title: "Heading 2", url: "#h2-empty", depth: 2 },
    ])
  })

  it("extracts paragraphs with text previews and ignores empty ones", () => {
    const nodes = [
      { id: "h1-1", type: "h1", children: [{ text: "Title" }] },
      { id: "p-empty", type: "p", children: [{ text: "" }] },
      { id: "p-1", type: "p", children: [{ text: "Underleaf is an AI document editor with block composition." }] },
    ]
    const items = extractBlockNavItems(nodes)
    expect(items).toHaveLength(2)
    expect(items[0]).toEqual({ title: "Title", url: "#h1-1", depth: 2 })
    expect(items[1].title).toBe("Underleaf is an AI document …")
    expect(items[1].url).toBe("#p-1")
    expect(items[1].depth).toBe(2)
  })

  it("extracts rich block types (code, table, math, callout, mermaid, chart, image, toc)", () => {
    const nodes = [
      { id: "code-1", type: "code_block", lang: "rust", children: [{ text: "fn main() {}" }] },
      { id: "table-1", type: "table", caption: "User growth", children: [] },
      { id: "math-1", type: "equation", texExpression: "E=mc^2", children: [] },
      { id: "callout-1", type: "callout", children: [{ text: "Important notice for users" }] },
      { id: "diag-1", type: "mermaid", caption: "Architecture", children: [] },
      { id: "chart-1", type: "chart", title: "Monthly Stats", children: [] },
      { id: "img-1", type: "img", caption: "Screenshot", children: [] },
      { id: "quote-1", type: "blockquote", children: [{ text: "Simplicity is prerequisite for reliability." }] },
      { id: "toc-1", type: "toc", children: [] },
      { id: "authors-1", type: "academic", children: [] },
      { id: "col-1", type: "column_group", children: [] },
      { id: "divider-1", type: "hr", children: [] },
    ]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([
      { title: "Code (rust)", url: "#code-1", depth: 3 },
      { title: "Table: User growth", url: "#table-1", depth: 3 },
      { title: "Math: E=mc^2", url: "#math-1", depth: 3 },
      { title: "Callout: Important notice for use…", url: "#callout-1", depth: 3 },
      { title: "Diagram: Architecture", url: "#diag-1", depth: 3 },
      { title: "Chart: Monthly Stats", url: "#chart-1", depth: 3 },
      { title: "Image: Screenshot", url: "#img-1", depth: 3 },
      { title: "Quote: Simplicity is prerequisi…", url: "#quote-1", depth: 3 },
      { title: "Table of Contents", url: "#toc-1", depth: 2 },
      { title: "Authors", url: "#authors-1", depth: 2 },
      { title: "Columns", url: "#col-1", depth: 2 },
      { title: "Divider", url: "#divider-1", depth: 2 },
    ])
  })

  it("returns a starting item when document only contains an empty paragraph", () => {
    const nodes = [{ id: "empty-p", type: "p", children: [{ text: "" }] }]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([{ title: "Document start", url: "#empty-p", depth: 2 }])
  })

  it("recomputes titles when Plate mutates a block in place", () => {
    const node = { id: "heading-1", type: "h1", children: [{ text: "Before" }] }
    expect(extractBlockNavItems([node])[0]).toEqual({ title: "Before", url: "#heading-1", depth: 2 })

    node.children[0].text = "After"
    expect(extractBlockNavItems([node])[0]).toEqual({ title: "After", url: "#heading-1", depth: 2 })
  })

  it("identifies only semantic heading blocks for active tracking", () => {
    expect(extractHeadingIds([
      { id: "intro", type: "h1", children: [{ text: "Intro" }] },
      { id: "body", type: "p", children: [{ text: "Body" }] },
      { id: "table", type: "table", children: [] },
      { id: "section", type: "heading", children: [{ text: "Section" }] },
    ])).toEqual(["intro", "section"])
  })
})

describe("scrollToBlock", () => {
  it("scrolls element with id into view", () => {
    const el = document.createElement("div")
    el.id = "block-abc"
    document.body.appendChild(el)

    scrollToBlock("#abc")
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" })
    document.body.removeChild(el)
  })

  it("scrolls element with data-block-id into view", () => {
    const el = document.createElement("div")
    el.setAttribute("data-block-id", "xyz")
    document.body.appendChild(el)

    scrollToBlock("#xyz")
    expect(el.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" })
    document.body.removeChild(el)
  })
})

describe("EditorBlocksNav", () => {
  it("renders block items with TOCMinimap", () => {
    const fakeEditor = {
      children: [
        { id: "h1-1", type: "h1", children: [{ text: "Getting Started" }] },
        { id: "p-1", type: "p", children: [{ text: "Welcome to the editor guide." }] },
      ],
    } as unknown as PlateEditor

    const { container } = render(<EditorBlocksNav editor={fakeEditor} />)
    const indicators = container.querySelectorAll("[data-depth]")
    expect(indicators).toHaveLength(2)
  })

  it("handles item click and invokes onItemClick callback", async () => {
    const onItemClick = vi.fn()
    const fakeEditor = {
      children: [
        { id: "h1-1", type: "h1", children: [{ text: "Overview" }] },
        { id: "h2-1", type: "h2", children: [{ text: "Architecture" }] },
      ],
    } as unknown as PlateEditor

    render(<EditorBlocksNav editor={fakeEditor} onItemClick={onItemClick} />)
    const trigger = screen.getByTestId("toc-minimap-trigger")
    act(() => {
      fireEvent.pointerEnter(trigger)
      fireEvent.mouseEnter(trigger)
    })

    const archLink = await screen.findByText("Architecture")
    expect(archLink).toBeDefined()
    fireEvent.click(archLink)

    expect(onItemClick).toHaveBeenCalledWith({
      title: "Architecture",
      url: "#h2-1",
      depth: 2,
    })
  })

  it("observes headings without registering observers for every block", () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    const originalIntersectionObserver = window.IntersectionObserver
    class TestIntersectionObserver {
      constructor() {}
      observe = observe
      disconnect = disconnect
    }
    Object.defineProperty(window, "IntersectionObserver", {
      configurable: true,
      value: TestIntersectionObserver,
    })

    const container = document.createElement("div")
    const heading = document.createElement("div")
    heading.id = "h1-1"
    const paragraph = document.createElement("div")
    paragraph.id = "p-1"
    container.append(heading, paragraph)
    document.body.appendChild(container)

    const scrollContainerRef = { current: container }
    const fakeEditor = {
      children: [
        { id: "h1-1", type: "h1", children: [{ text: "Overview" }] },
        { id: "p-1", type: "p", children: [{ text: "Body" }] },
      ],
    } as unknown as PlateEditor

    render(<EditorBlocksNav editor={fakeEditor} scrollContainerRef={scrollContainerRef} />)
    expect(observe).toHaveBeenCalledTimes(1)
    expect(observe).toHaveBeenCalledWith(heading)

    cleanup()
    container.remove()
    Object.defineProperty(window, "IntersectionObserver", {
      configurable: true,
      value: originalIntersectionObserver,
    })
  })
})
