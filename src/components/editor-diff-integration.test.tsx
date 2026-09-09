import { act, render, screen, waitFor } from "@testing-library/react"
import type { PlateEditor } from "platejs/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  getDocumentSnapshotKey,
  type DocumentSnapshotData,
  type DocumentVersionSnapshot,
  type SaveDocumentSnapshotOptions,
} from "@/editor/document/storage"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { useDocumentAutosave } from "@/editor/document/use-document"
import { DocumentDiff } from "./document-diff"

const saveLocalDocumentV2Mock = vi.fn()
const saveDocumentSnapshotMock = vi.fn()
const loadDocumentSnapshotsMock = vi.fn()

vi.mock("@/editor/document/storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/editor/document/storage")>()
  return {
    ...actual,
    saveLocalDocumentV2: (...args: unknown[]) => saveLocalDocumentV2Mock(...args),
    saveDocumentSnapshot: (...args: unknown[]) => saveDocumentSnapshotMock(...args),
    loadDocumentSnapshots: (...args: unknown[]) => loadDocumentSnapshotsMock(...args),
  }
})

function paragraph(id: string, text: string) {
  return { id, type: "p", children: [{ text }] }
}

function snapshotFromData(
  id: string,
  draftId: string,
  data: DocumentSnapshotData,
  options: SaveDocumentSnapshotOptions = {},
): DocumentVersionSnapshot {
  return {
    id,
    draftId,
    timestamp: Date.now(),
    title: data.title,
    nodeCount: data.content.length,
    type: options.type ?? "auto_save",
    label: options.label,
    data: {
      content: data.content,
      title: data.title,
      publishing: data.publishing,
      variables: data.variables,
    },
  }
}

function EditorWithDiff({ editor, documentId }: { editor: PlateEditor; documentId: string }) {
  const { saveNow } = useDocumentAutosave(editor)
  return (
    <div>
      <button type="button" onClick={() => void saveNow({ manualSnapshot: true })}>
        Manual Save
      </button>
      <DocumentDiff editor={editor} documentId={documentId} />
    </div>
  )
}

describe("Editor and Diff Integration", () => {
  const filePath = "/Users/test/Documents/notes.underleaf"
  const docId = "uuid-desktop-doc-1"

  beforeEach(() => {
    resetDocumentStore()
    saveLocalDocumentV2Mock.mockReset()
    saveDocumentSnapshotMock.mockReset()
    loadDocumentSnapshotsMock.mockReset()

    useDocumentStore.setState({
      id: docId,
      filePath,
      title: "Notes",
      publishing: {},
      variables: [],
      isLoaded: true,
      globalRevision: 0,
      savedRevision: 0,
    })

    saveLocalDocumentV2Mock.mockResolvedValue({ version: 1, filePath })
    loadDocumentSnapshotsMock.mockResolvedValue([])
  })

  it("handles edit -> local save -> snapshot revision bump -> diff reload -> snapshot displayed", async () => {
    const editor = {
      children: [paragraph("p1", "Initial text")],
    } as unknown as PlateEditor

    const inMemorySnapshots: DocumentVersionSnapshot[] = []
    loadDocumentSnapshotsMock.mockImplementation(async (key: string) => {
      expect(key).toBe(filePath)
      return [...inMemorySnapshots]
    })

    saveDocumentSnapshotMock.mockImplementation(
      async (key: string, data: DocumentSnapshotData, options: SaveDocumentSnapshotOptions) => {
        expect(key).toBe(filePath)
        const snap = snapshotFromData(`snap-${inMemorySnapshots.length + 1}`, key, data, options)
        inMemorySnapshots.unshift(snap)
        return snap.id
      },
    )

    render(<EditorWithDiff editor={editor} documentId={docId} />)

    // Initial state: empty diff
    await waitFor(() => expect(screen.getByText("No saved snapshots yet")).toBeInTheDocument())
    expect(loadDocumentSnapshotsMock).toHaveBeenCalledWith(filePath)

    // 1. Edit the editor content and mark store dirty
    ;(editor as { children: unknown[] }).children = [paragraph("p1", "Modified text in editor")]
    act(() => {
      useDocumentStore.getState().touchContent()
    })

    const initialRevision = useDocumentStore.getState().snapshotRevision

    // 2. Perform explicit save
    const saveButton = screen.getByRole("button", { name: "Manual Save" })
    await act(async () => {
      saveButton.click()
    })

    // 3. Local document was saved with the local path
    expect(saveLocalDocumentV2Mock).toHaveBeenCalledTimes(1)
    expect(saveLocalDocumentV2Mock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: docId,
        content: [paragraph("p1", "Modified text in editor")],
      }),
      { filePath },
    )

    // 4. Local snapshot was captured with the canonical filePath key and manual_save type
    expect(saveDocumentSnapshotMock).toHaveBeenCalledTimes(1)
    expect(saveDocumentSnapshotMock).toHaveBeenCalledWith(
      filePath,
      expect.objectContaining({
        content: [paragraph("p1", "Modified text in editor")],
        title: "Notes",
      }),
      { type: "manual_save" },
    )

    // 5. snapshotRevision was bumped in store
    await waitFor(() => {
      expect(useDocumentStore.getState().snapshotRevision).toBe(initialRevision + 1)
    })

    // 6. Diff component reloaded snapshots using filePath and rendered the snapshot
    await waitFor(() => {
      expect(loadDocumentSnapshotsMock).toHaveBeenCalledTimes(2)
    })
    expect(await screen.findByText("Working tree")).toBeInTheDocument()
    expect(await screen.findByText("No changes")).toBeInTheDocument()

    // 7. Make another edit in the working copy: the diff updates live against the snapshot
    ;(editor as { children: unknown[] }).children = [paragraph("p1", "Subsequent live edit")]
    act(() => {
      useDocumentStore.getState().touchContent()
    })

    await waitFor(() => {
      const diffBlock = screen.getByTestId("diff-block-p1")
      expect(diffBlock).toHaveTextContent("Modified")
      expect(diffBlock).toHaveTextContent("Subsequent")
    })
  })

  it("creates a manual_save snapshot when document is clean without re-saving file", async () => {
    const editor = {
      children: [paragraph("p1", "Existing clean content")],
    } as unknown as PlateEditor

    const inMemorySnapshots: DocumentVersionSnapshot[] = []
    loadDocumentSnapshotsMock.mockImplementation(async () => [...inMemorySnapshots])
    saveDocumentSnapshotMock.mockImplementation(
      async (key: string, data: DocumentSnapshotData, options: SaveDocumentSnapshotOptions) => {
        const snap = snapshotFromData("snap-clean-1", key, data, options)
        inMemorySnapshots.unshift(snap)
        return snap.id
      },
    )

    render(<EditorWithDiff editor={editor} documentId={docId} />)

    await waitFor(() => expect(screen.getByText("No saved snapshots yet")).toBeInTheDocument())

    // Document is clean (globalRevision === savedRevision === 0)
    expect(useDocumentStore.getState().globalRevision).toBe(useDocumentStore.getState().savedRevision)

    // Click Manual Save
    const saveButton = screen.getByRole("button", { name: "Manual Save" })
    await act(async () => {
      saveButton.click()
    })

    // saveLocalDocumentV2 should NOT be called because document is clean
    expect(saveLocalDocumentV2Mock).not.toHaveBeenCalled()

    // But saveDocumentSnapshot SHOULD be called with manual_save
    expect(saveDocumentSnapshotMock).toHaveBeenCalledTimes(1)
    expect(saveDocumentSnapshotMock).toHaveBeenCalledWith(
      filePath,
      expect.objectContaining({
        content: [paragraph("p1", "Existing clean content")],
        title: "Notes",
      }),
      { type: "manual_save" },
    )

    // Diff reloads and displays the snapshot
    await waitFor(() => {
      expect(screen.getByText("Working tree")).toBeInTheDocument()
    })
  })
})
