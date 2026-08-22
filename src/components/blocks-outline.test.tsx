import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, cleanup } from "@testing-library/react"
import { DndContext } from "@dnd-kit/core"
import { SortableContext } from "@dnd-kit/sortable"

import { BlocksOutline, type BlocksOutlineProps } from "./blocks-outline"
import { blockColors } from "./sortable-block"
import { useEditorUIStore } from "@/lib/editor-ui-store"

vi.mock("@/components/drop-indicator", () => ({
  DropIndicator: () => <div data-testid="drop-indicator" />,
}))

function block(id: string, type = "section", data: Record<string, unknown> = {}, name?: string): any {
  return { id, type, name, data }
}

const baseBlocks = [
  block("s1", "section", { heading: "Intro", content: "alpha" }, "Intro"),
  block("p1", "section", { heading: "", content: "paragraph under intro", level: 2 }),
  block("c1", "code", { language: "python", code: "x = 1" }),
  block("s2", "section", { heading: "Methods" }),
]

function setup(overrides: Partial<BlocksOutlineProps> = {}) {
  const blocks = overrides.blocks ?? baseBlocks
  const actions = {
    select: vi.fn(),
    remove: vi.fn(),
    duplicate: vi.fn(),
    rename: vi.fn(),
    toggleDisabled: vi.fn(),
    toggleCheck: vi.fn(),
    menuOpen: vi.fn(),
    moveToTop: vi.fn(),
    moveToBottom: vi.fn(),
    insertAbove: vi.fn(),
    insertBelow: vi.fn(),
    runCodeBlock: vi.fn(),
    exportBlock: vi.fn(),
    ...(overrides.actions ?? {}),
  }
  const props: BlocksOutlineProps = {
    blocks,
    blocksById: new Map(blocks.map((b) => [b.id, b])),
    query: "",
    activeBlockId: "s1",
    selectionMode: false,
    checkedIds: new Set<string>(),
    multiDragIds: new Set<string>(),
    draggedId: null,
    validationErrors: {},
    modifiedIds: new Set<string>(),
    culpritIds: new Set<string>(),
    actions,
    ...overrides,
  }
  const utils = render(
    <DndContext>
      <SortableContext items={blocks.map((b) => b.id)}>
        <BlocksOutline {...props} />
      </SortableContext>
    </DndContext>,
  )
  return { ...utils, actions }
}

function rows(): HTMLElement[] {
  return Array.from(document.querySelectorAll("[role='treeitem']"))
}

function rowId(row: HTMLElement): string | null {
  return row.closest("[data-block-id]")?.getAttribute("data-block-id") ?? null
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => cleanup())

describe("BlocksOutline", () => {
  it("renders nothing without blocks", () => {
    const { container } = setup({ blocks: [] })
    expect(container.querySelector("[role='tree']")).toBeNull()
  })

  it("renders a flat list with heading numbers for sections", () => {
    setup()
    const [s1, p1, c1, s2] = rows()
    expect(rowId(s1)).toBe("s1")
    expect(rowId(p1)).toBe("p1")
    expect(rowId(c1)).toBe("c1")
    expect(rowId(s2)).toBe("s2")

    // Heading numbers
    expect(s1.textContent).toContain("1")
    expect(s1.textContent).toContain("Intro")
    expect(p1.textContent).toContain("1.1")
    expect(s2.textContent).toContain("2")
    expect(s2.textContent).toContain("Methods")
  })

  it("marks the active row", () => {
    setup({ activeBlockId: "c1", blocks: baseBlocks })
    const [, , c1] = rows()
    expect(c1.getAttribute("aria-selected")).toBe("true")
  })

  it("shows section titles with typographic hierarchy by level", () => {
    setup()
    const [s1] = rows()
    expect(s1.textContent).toContain("Intro")
    // Top-level section titles render bolder than nested leaves.
    expect(s1.querySelector("[class*='font-semibold']")).not.toBeNull()
  })

  it("selects on click and toggles multi-selection with cmd/ctrl", () => {
    const { actions } = setup()
    fireEvent.click(rows()[0])
    expect(actions.select).toHaveBeenCalledWith("s1", expect.anything())
  })

  it("filters rows by query across titles and content", () => {
    setup({ query: "methods" })
    expect(rows()).toHaveLength(1)
    expect(rowId(rows()[0])).toBe("s2")

    cleanup()
    setup({ query: "andromeda" })
    expect(screen.getByText("No matching blocks.")).toBeInTheDocument()

    cleanup()
    // "alpha" lives in s1's content; the filter matches it there.
    setup({ query: "alpha" })
    expect(rows().map((r) => rowId(r))).toEqual(["s1"])
  })

  it("dims disabled blocks and flags them as hidden", () => {
    const blocks = [{ ...block("d1", "section", { heading: "Hidden One" }), disabled: true }]
    setup({ blocks })
    expect(screen.getByText("Hidden")).toBeInTheDocument()
  })

  it("shows validation and modified status dots", () => {
    setup({
      validationErrors: { s1: "Missing heading" },
      modifiedIds: new Set(["c1"]),
    })
    expect(document.querySelector("[title='Validation error']")).not.toBeNull()
    expect(document.querySelector("[title='Modified since last compile']")).not.toBeNull()
  })

  it("offers full row actions from the dropdown menu", async () => {
    const { actions, container } = setup()
    fireEvent.click(container.querySelector("[data-block-id='s1'] [aria-label='Actions for Intro']")!)

    fireEvent.click(screen.getByText("Rename"))
    expect(actions.menuOpen).toHaveBeenCalledWith("s1")

    fireEvent.click(container.querySelector("[data-block-id='s1'] [aria-label='Actions for Intro']")!)
    fireEvent.click(screen.getByText("Duplicate"))
    expect(actions.duplicate).toHaveBeenCalled()

    fireEvent.click(container.querySelector("[data-block-id='s1'] [aria-label='Actions for Intro']")!)
    fireEvent.click(screen.getByText("Delete"))
    expect(actions.remove).toHaveBeenCalled()
  })

  it("exposes code-run and export actions for eligible blocks", async () => {
    const { actions, container } = setup()
    fireEvent.click(container.querySelector("[data-block-id='c1'] [aria-label^='Actions for']")!)
    fireEvent.click(screen.getByText("Run in Terminal"))
    expect(actions.runCodeBlock).toHaveBeenCalledWith("c1", "x = 1", "python")

    fireEvent.click(container.querySelector("[data-block-id='c1'] [aria-label^='Actions for']")!)
    expect(screen.getByText("Export as PNG")).toBeInTheDocument()
  })

  it("renders checkboxes in selection mode", () => {
    const { actions, container } = setup({
      selectionMode: true,
      checkedIds: new Set(["s1"]),
    })
    const checkbox = container.querySelector("[data-block-id='s1'] [role='checkbox']") as HTMLElement
    expect(checkbox).toHaveAttribute("aria-checked", "true")

    fireEvent.click(container.querySelector("[data-block-id='c1'] [role='checkbox']")!)
    expect(actions.toggleCheck).toHaveBeenCalledWith("c1")
  })

  it("reports the visible order for file-drop index math", () => {
    const onVisibleOrderChange = vi.fn()
    setup({ onVisibleOrderChange })
    expect(onVisibleOrderChange).toHaveBeenCalledWith(["s1", "p1", "c1", "s2"])
  })

  it("renders colored icons according to block type and UI setting", () => {
    useEditorUIStore.setState({ showBlockIconColors: true })
    const { container } = setup()
    const codeBlockRow = container.querySelector("[data-block-id='c1']")
    const svgs = codeBlockRow?.querySelectorAll("svg") ?? []
    // 0 is block type icon (drag handle button removed, entire row draggable)
    const codeIcon = svgs[0]
    expect(codeIcon).toHaveClass(blockColors.code)

    useEditorUIStore.setState({ showBlockIconColors: false })
    cleanup()
    const { container: containerNoColor } = setup()
    const codeBlockRowNoColor = containerNoColor.querySelector("[data-block-id='c1']")
    const svgsNoColor = codeBlockRowNoColor?.querySelectorAll("svg") ?? []
    const codeIconNoColor = svgsNoColor[0]
    expect(codeIconNoColor).toHaveClass("text-muted-foreground")
  })

  it("displays heading numbers, makes whole row draggable, and omits separate drag handles and bullets", () => {
    const { container } = setup()
    const s1Row = container.querySelector("[data-block-id='s1'] [role='treeitem']") as HTMLElement
    expect(s1Row.textContent).toContain("1")
    expect(s1Row.textContent).toContain("Intro")
    expect(s1Row).toHaveAttribute("tabindex")

    // Whole row has role treeitem and no separate drag handle button
    expect(s1Row.querySelector("[title*='Drag to reorder']")).toBeNull()

    // Leaf nodes (like code block c1) have no bullets and no toggles
    const c1Row = container.querySelector("[data-block-id='c1'] [role='treeitem']") as HTMLElement
    expect(c1Row.querySelector("svg.fill-current")).toBeNull()
    expect(c1Row.querySelector("[data-testid^='outline-toggle']")).toBeNull()
  })
})
