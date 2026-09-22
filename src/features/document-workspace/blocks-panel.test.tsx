import { describe, expect, it, vi, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { createPlateEditor, Plate } from "platejs/react"

import {
  BlocksPanel,
  calculateDestinationIndex,
  extractBlockCards,
} from "./blocks-panel"
import * as blocksNavModule from "@/components/editor-blocks-nav"
import { useDocumentStore } from "@/editor/document/store"

describe("extractBlockCards", () => {
  it("returns an empty array for empty or non-array input", () => {
    expect(extractBlockCards(null)).toEqual([])
    expect(extractBlockCards(undefined)).toEqual([])
    expect(extractBlockCards([])).toEqual([])
  })

  it("extracts headings, paragraphs, and code blocks with expected metadata", () => {
    const nodes = [
      { id: "h-1", type: "h1", children: [{ text: "Introduction to Talex" }] },
      { id: "p-1", type: "p", children: [{ text: "This is a document paragraph." }] },
      { id: "c-1", type: "code_block", lang: "typescript", children: [{ text: "const x = 42;" }] },
    ]

    const cards = extractBlockCards(nodes)
    expect(cards).toHaveLength(3)

    expect(cards[0]).toMatchObject({
      id: "h-1",
      index: 0,
      type: "h1",
      name: "Heading 1",
      typeLabel: "H1",
      description: "Introduction to Talex",
    })

    expect(cards[1]).toMatchObject({
      id: "p-1",
      index: 1,
      type: "p",
      name: "Paragraph",
      typeLabel: "TEXT",
      description: "This is a document paragraph.",
    })

    expect(cards[2]).toMatchObject({
      id: "c-1",
      index: 2,
      type: "code_block",
      name: "Code (typescript)",
      typeLabel: "CODE",
      description: "const x = 42;",
    })
  })

  it("extracts rich block types: table, callout, math, mermaid, chart, image, quote, divider, page break", () => {
    const nodes = [
      { id: "tbl", type: "table", caption: "Metrics", children: [{ children: [] }, { children: [] }] },
      { id: "cal", type: "callout", children: [{ text: "Important notice" }] },
      { id: "mth", type: "math", texExpression: "\\sum_{i=1}^n x_i" },
      { id: "mrm", type: "mermaid", caption: "Architecture", source: "graph TD\nA-->B" },
      { id: "crt", type: "barchart", title: "Sales", children: [{ text: "" }] },
      { id: "drw", type: "drawing", caption: "Diagram sketch", children: [{ text: "" }] },
      { id: "img", type: "img", caption: "Screenshot", url: "https://example.com/pic.png" },
      { id: "qte", type: "blockquote", children: [{ text: "To be or not to be" }] },
      { id: "div", type: "hr", children: [{ text: "" }] },
      { id: "pgb", type: "page_break", children: [{ text: "" }] },
    ]

    const cards = extractBlockCards(nodes)
    expect(cards).toHaveLength(10)

    expect(cards[0].name).toBe("Table: Metrics")
    expect(cards[0].typeLabel).toBe("TABLE")
    expect(cards[0].description).toBe("2 rows · Data table")

    expect(cards[1].name).toBe("Callout")
    expect(cards[1].description).toBe("Important notice")

    expect(cards[2].name).toBe("Equation")
    expect(cards[2].description).toBe("\\sum_{i=1}^n x_i")

    expect(cards[3].name).toBe("Diagram: Architecture")
    expect(cards[3].typeLabel).toBe("MERMAID")

    expect(cards[4].name).toBe("Chart: Sales")
    expect(cards[4].typeLabel).toBe("CHART")

    expect(cards[5].name).toBe("Drawing: Diagram sketch")

    expect(cards[6].name).toBe("Image: Screenshot")
    expect(cards[6].typeLabel).toBe("IMAGE")
    expect(cards[6].imageUrl).toBe("https://example.com/pic.png")
    expect(cards[6].colorStyle).toContain("sky")

    expect(cards[7].name).toBe("Quote")
    expect(cards[7].description).toBe("To be or not to be")

    expect(cards[8].name).toBe("Divider")
    expect(cards[8].typeLabel).toBe("DIVIDER")

    expect(cards[9].name).toBe("Page Break")
    expect(cards[9].typeLabel).toBe("BREAK")
  })

  it("truncates long descriptions with an ellipsis", () => {
    const longText = "A".repeat(120)
    const cards = extractBlockCards([{ id: "p-long", type: "p", children: [{ text: longText }] }])
    expect(cards[0].description.length).toBe(71) // 70 + '…'
    expect(cards[0].description.endsWith("…")).toBe(true)
  })

  it("provides fallback id and empty block descriptions", () => {
    const cards = extractBlockCards([
      { type: "p", children: [{ text: "" }] },
      { type: "h2", children: [{ text: "" }] },
    ])
    expect(cards[0].id).toBe("block-0")
    expect(cards[0].description).toBe("Empty paragraph")
    expect(cards[1].id).toBe("block-1")
    expect(cards[1].description).toBe("Heading 2")
  })

  it("uses persisted labels and exposes disabled state", () => {
    const cards = extractBlockCards([
      { id: "labeled", type: "p", label: "Executive summary", disabled: true, children: [{ text: "Summary" }] },
    ])

    expect(cards[0]).toMatchObject({
      name: "Executive summary",
      label: "Executive summary",
      isDisabled: true,
    })
  })

  it("classifies the canonical pagebreak type", () => {
    expect(extractBlockCards([{ id: "break", type: "pagebreak", children: [{ text: "" }] }])[0])
      .toMatchObject({ name: "Page Break", typeLabel: "BREAK" })
  })
})

describe("calculateDestinationIndex", () => {
  it("calculates correct indices when moving downwards", () => {
    // Moving index 0 before index 2 (between 1 and 2)
    expect(calculateDestinationIndex(0, 2, "before")).toBe(1)
    // Moving index 0 after index 2 (between 2 and 3)
    expect(calculateDestinationIndex(0, 2, "after")).toBe(2)
  })

  it("calculates correct indices when moving upwards", () => {
    // Moving index 3 before index 1 (between 0 and 1)
    expect(calculateDestinationIndex(3, 1, "before")).toBe(1)
    // Moving index 3 after index 1 (between 1 and 2)
    expect(calculateDestinationIndex(3, 1, "after")).toBe(2)
  })

  it("returns same index when dropping on self", () => {
    expect(calculateDestinationIndex(1, 1, "before")).toBe(1)
    expect(calculateDestinationIndex(1, 1, "after")).toBe(1)
  })
})

describe("BlocksPanel component", () => {
  const paragraph = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
  const heading = (id: string, text: string) => ({ id, type: "h1", children: [{ text }] })
  const code = (id: string, text: string) => ({ id, type: "code_block", lang: "js", children: [{ text }] })

  let editor: ReturnType<typeof createPlateEditor>

  beforeEach(() => {
    editor = createPlateEditor({
      value: [
        heading("h-1", "My Document Title"),
        paragraph("p-1", "First paragraph content."),
        paragraph("p-2", "Second paragraph text."),
        code("c-1", "console.log('hi');"),
      ],
    })
    vi.spyOn(blocksNavModule, "scrollToBlock").mockImplementation(() => {})
  })

  function renderPanel(props: React.ComponentProps<typeof BlocksPanel>) {
    return render(
      <Plate editor={props.editor}>
        <BlocksPanel {...props} />
      </Plate>
    )
  }

  it("renders restyled block rows with names, type metadata, and descriptions", () => {
    renderPanel({ editor })

    expect(screen.getByRole("searchbox", { name: "Filter blocks" })).toHaveAttribute("placeholder", "Filter blocks…")

    expect(screen.getByText("Heading 1")).toBeInTheDocument()
    expect(screen.getByRole("listitem", { name: "Heading 1: My Document Title" })).toBeInTheDocument()

    expect(screen.getByRole("listitem", { name: "Paragraph: First paragraph content." })).toBeInTheDocument()
    expect(screen.getByRole("listitem", { name: "Paragraph: Second paragraph text." })).toBeInTheDocument()
    expect(screen.getByText("Code (js)")).toBeInTheDocument()
    expect(screen.getByRole("listitem", { name: "Code (js): console.log('hi');" })).toBeInTheDocument()
  })

  it("filters blocks with the search input", () => {
    renderPanel({ editor })

    const searchInput = screen.getByRole("searchbox", { name: "Filter blocks" })
    fireEvent.change(searchInput, { target: { value: "Second" } })

    expect(screen.getByRole("listitem", { name: "Paragraph: Second paragraph text." })).toBeInTheDocument()
    expect(screen.queryByRole("listitem", { name: "Paragraph: First paragraph content." })).not.toBeInTheDocument()
    expect(screen.queryByRole("listitem", { name: "Heading 1: My Document Title" })).not.toBeInTheDocument()
  })

  it("scrolls to block and selects node on card click", () => {
    const scrollToSpy = vi.spyOn(blocksNavModule, "scrollToBlock")
    const selectSpy = vi.spyOn(editor.tf, "select")

    renderPanel({ editor })

    const card = screen.getByRole("listitem", { name: "Paragraph: First paragraph content." })
    fireEvent.click(card)

    expect(scrollToSpy).toHaveBeenCalledWith("p-1")
    expect(selectSpy).toHaveBeenCalledWith([1])
  })

  it("reorders blocks from a compact overflow menu", () => {
    const touchSpy = vi.spyOn(useDocumentStore.getState(), "touchContent")

    renderPanel({ editor })

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[1])
    fireEvent.click(screen.getByText("Move up"))

    expect(editor.children[1]).toMatchObject(paragraph("p-2", "Second paragraph text."))
    expect(editor.children[2]).toMatchObject(paragraph("p-1", "First paragraph content."))
    expect(touchSpy).toHaveBeenCalled()
  })

  it("renames a block from its overflow menu", () => {
    const touchSpy = vi.spyOn(useDocumentStore.getState(), "touchContent")

    renderPanel({ editor })

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[0])
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename block" }))

    const input = screen.getByRole("textbox", { name: "Rename Paragraph" })
    fireEvent.change(input, { target: { value: "Overview" } })
    fireEvent.submit(input.closest("form") as HTMLFormElement)

    expect(editor.children[1]).toMatchObject({ label: "Overview" })
    expect(screen.getByText("Overview")).toBeInTheDocument()
    expect(touchSpy).toHaveBeenCalled()
  })

  it("disables and re-enables a block from its overflow menu", () => {
    const touchSpy = vi.spyOn(useDocumentStore.getState(), "touchContent")

    renderPanel({ editor })

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[0])
    fireEvent.click(screen.getByRole("menuitem", { name: "Disable block" }))

    expect(editor.children[1]).toMatchObject({ disabled: true })
    expect(screen.getByRole("listitem", { name: "Paragraph: First paragraph content." })).toHaveAttribute("aria-disabled", "true")

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[0])
    fireEvent.click(screen.getByRole("menuitem", { name: "Enable block" }))

    expect(editor.children[1]).toMatchObject({ disabled: false })
    expect(touchSpy).toHaveBeenCalledTimes(2)
  })

  it("deletes a block from its overflow menu", () => {
    const touchSpy = vi.spyOn(useDocumentStore.getState(), "touchContent")

    renderPanel({ editor })

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[0])
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete block" }))

    expect(editor.children).toHaveLength(3)
    expect(editor.children).not.toContainEqual(paragraph("p-1", "First paragraph content."))
    expect(touchSpy).toHaveBeenCalled()
  })

  it("reorders blocks using HTML5 drag and drop", () => {
    const touchSpy = vi.spyOn(useDocumentStore.getState(), "touchContent")

    renderPanel({ editor })

    const cards = screen.getAllByRole("listitem")
    const sourceCard = cards[0] // heading at index 0
    const targetCard = cards[2] // paragraph 2 at index 2

    const dataTransfer = {
      setData: vi.fn(),
      getData: vi.fn(),
      effectAllowed: "",
      dropEffect: "",
    }

    // Start dragging card 0
    fireEvent.dragStart(sourceCard, { dataTransfer })
    expect(dataTransfer.setData).toHaveBeenCalledWith("text/plain", "0")

    // Drag over card 2 below midpoint (position: after)
    vi.spyOn(targetCard, "getBoundingClientRect").mockReturnValue({
      top: 100,
      height: 40,
      bottom: 140,
      left: 0,
      right: 200,
      width: 200,
      x: 0,
      y: 100,
      toJSON: () => {},
    })

    fireEvent.dragOver(targetCard, { clientY: 130, dataTransfer })

    // Drop onto target card (source 0 to after 2 -> destination 2)
    fireEvent.drop(targetCard, { dataTransfer })

    // Node 0 should have moved to index 2
    expect(editor.children[2]).toMatchObject(heading("h-1", "My Document Title"))
    expect(touchSpy).toHaveBeenCalled()
  })

  it("disables drag and reorder when isMutationLocked is true", () => {
    renderPanel({ editor, isMutationLocked: true })

    const cards = screen.getAllByRole("listitem")
    expect(cards[0]).toHaveAttribute("draggable", "false")

    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Paragraph" })[0])
    expect(screen.getByRole("menuitem", { name: "Move up" })).toHaveAttribute("data-disabled", "")
  })

  it("displays empty state when document has no blocks", () => {
    render(<BlocksPanel editor={editor} nodes={[]} />)

    expect(screen.getByText("No blocks in document.")).toBeInTheDocument()
  })

  it("renders image thumbnails and Phosphor icons on callout block cards", () => {
    const imageEditor = createPlateEditor({
      value: [
        { id: "img-1", type: "img", caption: "Nature photo", url: "https://example.com/mountain.jpg" },
        { id: "cal-1", type: "callout", icon: "💡", children: [{ text: "Pro tip" }] },
        { id: "cal-2", type: "callout", icon: "warning", children: [{ text: "Caution" }] },
      ],
    })

    renderPanel({ editor: imageEditor })

    // Verify image thumbnail rendered with src
    const imgEl = screen.getByRole("img", { name: "Image: Nature photo" })
    expect(imgEl).toBeInTheDocument()
    expect(imgEl).toHaveAttribute("src", "https://example.com/mountain.jpg")

    // Verify callouts do not render raw emoji text
    expect(screen.queryByText("💡")).not.toBeInTheDocument()

    // Verify callout cards rendered with proper titles and labels
    expect(screen.getByRole("listitem", { name: "Callout: Pro tip" })).toBeInTheDocument()
    expect(screen.getByRole("listitem", { name: "Callout: Caution" })).toBeInTheDocument()
  })

  it("renders block type icons without a background and at the larger size", () => {
    renderPanel({ editor })

    const icon = screen
      .getByRole("listitem", { name: "Paragraph: First paragraph content." })
      .querySelectorAll("svg")[1]

    expect(icon).toHaveClass("size-5")
    expect(icon?.className.baseVal).not.toMatch(/(?:^|\s)(?:bg|dark:bg)-/)
  })
})
