import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { DndContext } from "react-dnd"
import { useContext } from "react"
import { createPlateEditor } from "platejs/react"
import { PlaceholderPlugin } from "@platejs/media/react"
import { DndPlugin } from "@platejs/dnd"
import { DndKit, PlateDndProvider, getGlobalDragDropManager } from "./dnd-kit"

function Consumer({ label }: { label: string }) {
  const { dragDropManager } = useContext(DndContext)
  return (
    <div>
      <span>{label}</span>
      <span data-testid={`${label}-manager`}>{dragDropManager ? "has-manager" : "no-manager"}</span>
    </div>
  )
}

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
