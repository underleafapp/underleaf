import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DndContext } from "react-dnd"
import { useContext } from "react"
import { createPlateEditor } from "platejs/react"
import { PlaceholderPlugin } from "@platejs/media/react"
import { DndPlugin } from "@platejs/dnd"
import { DndKit, PlateDndProvider, dropOutsideBlocks, getGlobalDragDropManager, nearestTopLevelBlock } from "./dnd-kit"

function Consumer({ label }: { label: string }) {
  const { dragDropManager } = useContext(DndContext)
  return (
    <div>
      <span>{label}</span>
      <span data-testid={`${label}-manager`}>{dragDropManager ? "has-manager" : "no-manager"}</span>
    </div>
  )
}

/** An editor whose top-level blocks sit at the given [top, bottom] client ranges, with gaps between them. */
function editorWithBoxes(boxes: Array<[number, number]>) {
  const editor = createPlateEditor({
    plugins: [PlaceholderPlugin, ...DndKit],
    value: boxes.map((_, index) => ({ id: `b${index}`, type: "p", children: [{ text: `block ${index}` }] })),
  })
  const root = document.createElement("div")
  boxes.forEach(([top, bottom], index) => {
    const wrapper = document.createElement("div")
    wrapper.className = "slate-blockWrapper"
    wrapper.dataset.blockId = `b${index}`
    wrapper.getBoundingClientRect = () => ({ top, bottom, height: bottom - top, left: 0, right: 600, width: 600, x: 0, y: top, toJSON: () => ({}) })
    root.append(wrapper)
  })
  // A nested block (in a column, say) is never the answer.
  const nested = document.createElement("div")
  nested.className = "slate-blockWrapper"
  nested.dataset.blockId = "nested"
  nested.getBoundingClientRect = () => ({ top: 0, bottom: 1000, height: 1000, left: 0, right: 600, width: 600, x: 0, y: 0, toJSON: () => ({}) })
  root.append(nested)
  const toDOMNode = editor.api.toDOMNode
  editor.api.toDOMNode = ((node: unknown) => (node === editor ? root : toDOMNode(node as never))) as typeof editor.api.toDOMNode
  return editor
}

describe("drops outside every block's own box", () => {
  const boxes: Array<[number, number]> = [[100, 140], [150, 190], [420, 460]]

  it("finds the block level with the pointer, or the nearest one across a gap", () => {
    const editor = editorWithBoxes(boxes)
    expect(nearestTopLevelBlock(editor, 120)?.element.id).toBe("b0")
    expect(nearestTopLevelBlock(editor, 144)?.element.id).toBe("b0")
    expect(nearestTopLevelBlock(editor, 147)?.element.id).toBe("b1")
    // The gap between two pages: closer to the block on the next page.
    expect(nearestTopLevelBlock(editor, 400)?.element.id).toBe("b2")
    expect(nearestTopLevelBlock(editor, 10)?.element.id).toBe("b0")
    expect(nearestTopLevelBlock(editor, 900)?.element.id).toBe("b2")
  })

  it("moves the dragged block beside the nearest block", () => {
    const editor = editorWithBoxes(boxes)
    const monitor = (y: number) => ({ didDrop: () => false, canDrop: () => true, isOver: () => true, getClientOffset: () => ({ x: 0, y }) }) as any
    const dragItem = (id: string) => ({ id, editorId: editor.id, element: editor.children.find((node) => node.id === id) }) as any

    // In the gap above the block on the next page: before it.
    dropOutsideBlocks(editor, dragItem("b0"), monitor(400))
    expect(editor.children.map((node) => node.id)).toEqual(["b1", "b0", "b2"])
    // Below the last block: at the end.
    dropOutsideBlocks(editor, dragItem("b1"), monitor(900))
    expect(editor.children.map((node) => node.id)).toEqual(["b0", "b2", "b1"])
  })
})

describe("PlateDndProvider", () => {
  it("renders children and provides a DragDropManager", () => {
    render(
      <PlateDndProvider>
        <Consumer label="child1" />
      </PlateDndProvider>
    )

    expect(screen.getByText("child1")).toBeInTheDocument()
    expect(screen.getByTestId("child1-manager").textContent).toBe("has-manager")
  })

  it("does not throw when multiple PlateDndProviders are rendered concurrently", () => {
    expect(() => {
      render(
        <div>
          <PlateDndProvider>
            <Consumer label="editor1" />
          </PlateDndProvider>
          <PlateDndProvider>
            <Consumer label="editor2" />
          </PlateDndProvider>
        </div>
      )
    }).not.toThrow()

    expect(screen.getByText("editor1")).toBeInTheDocument()
    expect(screen.getByText("editor2")).toBeInTheDocument()
    expect(screen.getByTestId("editor1-manager").textContent).toBe("has-manager")
    expect(screen.getByTestId("editor2-manager").textContent).toBe("has-manager")
  })

  it("defers to an existing DndContext without creating a second backend", () => {
    render(
      <PlateDndProvider>
        <PlateDndProvider>
          <Consumer label="nested" />
        </PlateDndProvider>
      </PlateDndProvider>
    )

    expect(screen.getByText("nested")).toBeInTheDocument()
    expect(screen.getByTestId("nested-manager").textContent).toBe("has-manager")
  })

  it("returns the same singleton manager on window", () => {
    const manager1 = getGlobalDragDropManager()
    const manager2 = getGlobalDragDropManager()
    expect(manager1).toBe(manager2)
    expect(manager1).not.toBeNull()
  })

  it("inserts UUID-identified placeholders and registers uploading files on drop", () => {
    const editor = createPlateEditor({
      plugins: [PlaceholderPlugin, ...DndKit],
    })
    const file = new File(["test-img"], "photo.png", { type: "image/png" })
    const onDropFiles = editor.getOptions(DndPlugin).onDropFiles

    expect(typeof onDropFiles).toBe("function")

    onDropFiles!({
      dragItem: { files: [file] },
      editor,
      target: [0],
    } as any)

    const placeholderNode = editor.children.find((n: any) => n.type === "placeholder") as any
    expect(placeholderNode).toBeDefined()
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    expect(UUID_RE.test(placeholderNode.id)).toBe(true)
    expect(placeholderNode.mediaType).toBe("img")

    const api = editor.getApi(PlaceholderPlugin)
    const storedFile = api.placeholder.getUploadingFile(placeholderNode.id)
    expect(storedFile).toBe(file)
  })
})
