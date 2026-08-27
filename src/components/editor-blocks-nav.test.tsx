import { describe, it, expect, vi, beforeAll, afterEach } from "vitest"
import { render, screen, cleanup, fireEvent } from "@testing-library/react"
import { extractBlockNavItems, scrollToBlock, EditorBlocksNav } from "./editor-blocks-nav"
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
      { title: "Main Introduction", href: "#h1-1" },
      { title: "Background & Details", href: "#h2-1" },
      { title: "Sub-section", href: "#h3-1" },
      { title: "Level 4", href: "#h4-1" },
    ])
  })

  it("handles empty heading titles with fallbacks", () => {
    const nodes = [
      { id: "h1-empty", type: "h1", children: [{ text: "" }] },
      { id: "h2-empty", type: "h2", children: [{ text: "   " }] },
    ]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([
      { title: "Heading 1", href: "#h1-empty" },
      { title: "Heading 2", href: "#h2-empty" },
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
    expect(items[0]).toEqual({ title: "Title", href: "#h1-1" })
    expect(items[1].title).toBe("Underleaf is an AI document …")
    expect(items[1].href).toBe("#p-1")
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
      { title: "Code (rust)", href: "#code-1" },
      { title: "Table: User growth", href: "#table-1" },
      { title: "Math: E=mc^2", href: "#math-1" },
      { title: "Callout: Important notice for use…", href: "#callout-1" },
      { title: "Diagram: Architecture", href: "#diag-1" },
      { title: "Chart: Monthly Stats", href: "#chart-1" },
      { title: "Image: Screenshot", href: "#img-1" },
      { title: "Quote: Simplicity is prerequisi…", href: "#quote-1" },
      { title: "Table of Contents", href: "#toc-1" },
      { title: "Authors", href: "#authors-1" },
      { title: "Columns", href: "#col-1" },
      { title: "Divider", href: "#divider-1" },
    ])
  })

  it("returns a starting item when document only contains an empty paragraph", () => {
    const nodes = [{ id: "empty-p", type: "p", children: [{ text: "" }] }]
    const items = extractBlockNavItems(nodes)
    expect(items).toEqual([{ title: "Document start", href: "#empty-p" }])
  })

  it("recomputes titles when Plate mutates a block in place", () => {
    const node = { id: "heading-1", type: "h1", children: [{ text: "Before" }] }
    expect(extractBlockNavItems([node])[0]).toEqual({ title: "Before", href: "#heading-1" })

    node.children[0].text = "After"
    expect(extractBlockNavItems([node])[0]).toEqual({ title: "After", href: "#heading-1" })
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
  it("renders block items with LineNav", () => {
    const fakeEditor = {
      children: [
        { id: "h1-1", type: "h1", children: [{ text: "Getting Started" }] },
        { id: "p-1", type: "p", children: [{ text: "Welcome to the editor guide." }] },
      ],
    } as unknown as PlateEditor

    render(<EditorBlocksNav editor={fakeEditor} />)
    expect(screen.getByText("Blocks")).toBeInTheDocument()
    expect(screen.getByText("2 blocks")).toBeInTheDocument()
    expect(screen.getByText("Getting Started")).toBeInTheDocument()
    expect(screen.getByText("Welcome to the editor guide.")).toBeInTheDocument()
  })

  it("handles item click and invokes onItemClick callback", () => {
    const onItemClick = vi.fn()
    const fakeEditor = {
      children: [
        { id: "h1-1", type: "h1", children: [{ text: "Overview" }] },
        { id: "h2-1", type: "h2", children: [{ text: "Architecture" }] },
      ],
    } as unknown as PlateEditor

    render(<EditorBlocksNav editor={fakeEditor} onItemClick={onItemClick} />)
    const archLink = screen.getByText("Architecture").closest("a")
    expect(archLink).toBeDefined()
    fireEvent.click(archLink!)

    expect(onItemClick).toHaveBeenCalledWith({
      title: "Architecture",
      href: "#h2-1",
    })
  })
})
