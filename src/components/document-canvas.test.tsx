import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { useDraftStore } from "@/lib/draft-store"
import { DocumentCanvas, type DocumentCanvasProps } from "./document-canvas"

const platePropsSpy = vi.fn()

vi.mock("@/components/plate-document-editor", () => ({
  PlateDocumentEditor: (props: Record<string, unknown>) => {
    platePropsSpy(props)
    return <div data-testid="plate-document-editor" />
  },
}))

function block(id: string, type = "paragraph"): any {
  return { id, type, data: type === "paragraph" ? { content: id } : {} }
}

function props(overrides: Partial<DocumentCanvasProps> = {}): DocumentCanvasProps {
  return {
    blocks: [block("one"), block("two")],
    activeBlockId: "one",
    onScrollActivate: vi.fn(),
    onMove: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onInsertAfter: vi.fn(),
    onSelect: vi.fn(),
    onReorder: vi.fn(),
    onDeleteEmpty: vi.fn(),
    onAddFirstBlock: vi.fn(),
    renderEditor: (current) => <div data-testid={`legacy-${current.id}`} />,
    ...overrides,
  }
}

beforeEach(() => {
  platePropsSpy.mockClear()
  useDraftStore.setState({
    draftId: "draft-plate",
    title: "Plate document",
    blocks: [],
    selectedId: null,
  })
})

afterEach(() => cleanup())

describe("DocumentCanvas Plate host", () => {
  it("mounts exactly one unified Plate editor", () => {
    render(<DocumentCanvas {...props()} />)

    expect(screen.getAllByTestId("plate-document-editor")).toHaveLength(1)
    expect(screen.getByTestId("document-canvas")).toBeInTheDocument()
  })

  it("projects the current draft and blocks into Plate", () => {
    const input = props()
    render(<DocumentCanvas {...input} />)

    const plateProps = platePropsSpy.mock.calls.at(-1)?.[0] as any
    expect(plateProps.draftId).toBe("draft-plate")
    expect(plateProps.title).toBe("Plate document")
    expect(plateProps.blocks).toBe(input.blocks)
    expect(plateProps.renderLegacyBlock).toBe(input.renderEditor)
  })

  it("routes Plate document changes directly into the durable draft store", () => {
    render(<DocumentCanvas {...props()} />)
    const plateProps = platePropsSpy.mock.calls.at(-1)?.[0] as any
    const next = [block("changed")]

    plateProps.onBlocksChange(next)
    plateProps.onTitleChange("Changed title")

    expect(useDraftStore.getState().blocks).toEqual(next)
    expect(useDraftStore.getState().title).toBe("Changed title")
  })

  it("keeps stable block selection connected to the surrounding product shell", () => {
    const onSelect = vi.fn()
    render(<DocumentCanvas {...props({ onSelect })} />)
    const plateProps = platePropsSpy.mock.calls.at(-1)?.[0] as any

    plateProps.onSelectBlock("two")

    expect(onSelect).toHaveBeenCalledWith("two")
  })

  it("does not invoke legacy split, merge, scroll-spy, or reorder callbacks", () => {
    const onScrollActivate = vi.fn()
    const onSplitBlock = vi.fn()
    const onMergeBlock = vi.fn()
    const onReorder = vi.fn()

    render(
      <DocumentCanvas
        {...props({ onScrollActivate, onSplitBlock, onMergeBlock, onReorder })}
      />,
    )

    expect(onScrollActivate).not.toHaveBeenCalled()
    expect(onSplitBlock).not.toHaveBeenCalled()
    expect(onMergeBlock).not.toHaveBeenCalled()
    expect(onReorder).not.toHaveBeenCalled()
  })
})
