import { act, cleanup, renderHook } from "@testing-library/react"
import { HistoryPlugin } from "platejs"
import { createPlateEditor } from "platejs/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const storage = vi.hoisted(() => ({ save: vi.fn(), snapshot: vi.fn() }))
vi.mock("@/editor/document/storage", async (original) => ({
  ...await original(),
  saveDocumentV2: storage.save,
  saveDocumentSnapshot: storage.snapshot,
}))
vi.mock("@/lib/desktop-env", () => ({ isDesktop: () => false }))
vi.mock("@/lib/report-error", () => ({ captureSentryExceptionDeferred: vi.fn() }))
vi.mock("@/lib/analytics", () => ({ Analytics: { saveConflict: vi.fn() } }))

import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { useDocumentAutosave } from "@/editor/document/use-document"
import { DocumentStorageError } from "@/editor/document/storage"
import { createEditorDocumentToolPort } from "./editor-port"
import { createDocumentToolService } from "./service"

const initialContent = [
  { id: "intro", type: "p", children: [{ text: "Original introduction", bold: true }] },
  { id: "preserved", type: "p", children: [{ text: "Keep this exactly", italic: true }], custom: { evidence: "source-1" } },
]

function setup() {
  const editor = createPlateEditor({ plugins: [HistoryPlugin], value: structuredClone(initialContent) })
  const persistence = renderHook(() => useDocumentAutosave(editor))
  const port = createEditorDocumentToolPort({
    editor,
    documentId: "live-document",
    saveBarrier: () => persistence.result.current.saveBarrier(),
    canEdit: () => true,
  })
  const service = createDocumentToolService(port)
  const request = {
    documentId: "live-document",
    expectedRevision: port.read().revision,
    operationId: "edit-1",
    operations: [
      { name: "replaceNode", args: { nodeId: "intro", node: { ...initialContent[0], children: [{ text: "Revised introduction", bold: true }] } } },
      { name: "setTitle", args: { title: "Revised report" } },
      { name: "setPublishing", args: { publishing: { fontSize: 12 } } },
      { name: "setVariables", args: { variables: [{ key: "author", value: "Test author" }] } },
    ] as Array<{ name: string; args: Record<string, unknown> }>,
  }
  return { editor, persistence, port, service, request }
}

beforeEach(() => {
  resetDocumentStore()
  useDocumentStore.setState({
    id: "live-document", isLoaded: true, title: "Original report",
    publishing: { fontSize: 11 }, variables: [], saveStatus: "saved", cloudVersion: 1,
    createdAt: "2026-10-11T00:00:00Z",
  })
  storage.save.mockReset().mockResolvedValue({ version: 2 })
  storage.snapshot.mockReset().mockResolvedValue("checkpoint")
})

afterEach(() => {
  cleanup()
  resetDocumentStore()
})

describe("live tools through Plate history and the document save barrier", () => {
  it("persists native unsaved content and groups content and metadata into one undo/redo batch", async () => {
    const { editor, port, service, request } = setup()
    // This edit is newer than any saved cloud copy; the tool must read Plate.
    act(() => {
      editor.tf.setNodes({ custom: { evidence: "unsaved-source" } }, { at: [1] })
      useDocumentStore.getState().touchContent()
    })
    request.expectedRevision = port.read().revision
    const before = structuredClone(editor.children)
    const batchesBefore = editor.history.undos.length
    let result!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { result = await service.execute("applyDocumentChanges", request) })
    expect(result).toMatchObject({ success: true, applied: true, saved: true })
    expect(editor.history.undos).toHaveLength(batchesBefore + 1)
    expect(editor.children[1]).toEqual(before[1])
    const persisted = storage.save.mock.calls[0][0]
    expect(persisted).toMatchObject({
      version: 2, id: "live-document", title: "Revised report",
      publishing: { fontSize: 12 }, variables: [{ key: "author", value: "Test author" }],
    })
    expect(persisted.content).toEqual(editor.children)
    expect(persisted.content[1].custom.evidence).toBe("unsaved-source")
    expect(useDocumentStore.getState().savedRevision).toBe(useDocumentStore.getState().globalRevision)

    act(() => editor.undo())
    expect(editor.children).toEqual(before)
    expect(useDocumentStore.getState()).toMatchObject({ title: "Original report", publishing: { fontSize: 11 }, variables: [] })
    act(() => editor.redo())
    expect(editor.children[0].children).toEqual([{ text: "Revised introduction", bold: true }])
    expect(useDocumentStore.getState().title).toBe("Revised report")
    service.dispose()
  })

  it("rejects an invalid later operation before touching Plate history or persistence", async () => {
    const { editor, service, request } = setup()
    const before = structuredClone(editor.children)
    request.operations.push({ name: "removeNodes", args: { nodeIds: ["missing"] } })
    let result!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { result = await service.execute("applyDocumentChanges", request) })
    expect(result.success).toBe(false)
    expect(editor.children).toEqual(before)
    expect(editor.history.undos).toHaveLength(0)
    expect(useDocumentStore.getState().title).toBe("Original report")
    expect(storage.save).not.toHaveBeenCalled()
    service.dispose()
  })

  it("refuses tool undo when a subsequent user edit would be overwritten", async () => {
    const { editor, service, request } = setup()
    let applied!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { applied = await service.execute("applyDocumentChanges", request) })
    act(() => {
      editor.tf.setNodes({ custom: { evidence: "newer-user-change" } }, { at: [1] })
      useDocumentStore.getState().touchContent()
    })
    let undo!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { undo = await service.execute("undoDocumentChanges", { expectedAppliedRevision: applied.appliedRevision }) })
    expect(undo.success).toBe(false)
    expect(editor.children[1].custom).toEqual({ evidence: "newer-user-change" })
    expect(useDocumentStore.getState().title).toBe("Revised report")
    service.dispose()
  })

  it("keeps guarded undo available after deferred Plate save bookkeeping", async () => {
    storage.save.mockImplementationOnce(async () => {
      // Plate can deliver its onValueChange after the snapshot application.
      useDocumentStore.getState().touchContent()
      return { version: 2 }
    })
    const { editor, port, service, request } = setup()
    let applied!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { applied = await service.execute("applyDocumentChanges", request) })
    expect(applied).toMatchObject({ success: true, saved: true })
    expect(applied.appliedRevision).toBe(port.read().revision)
    await act(async () => {
      expect(await service.execute("undoDocumentChanges", { expectedAppliedRevision: applied.appliedRevision }))
        .toMatchObject({ success: true, applied: true, saved: true })
    })
    expect(editor.children).toEqual(initialContent)
    expect(useDocumentStore.getState().title).toBe("Original report")
    service.dispose()
  })

  it("refuses undo when a newer history batch ends with the same native state", async () => {
    const { editor, service, request } = setup()
    let applied!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { applied = await service.execute("applyDocumentChanges", request) })
    act(() => {
      editor.tf.withNewBatch(() => {
        editor.tf.setNodes({ custom: { evidence: "temporary user edit" } }, { at: [1] })
        editor.tf.setNodes({ custom: initialContent[1].custom }, { at: [1] })
      })
    })
    let undo!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { undo = await service.execute("undoDocumentChanges", { expectedAppliedRevision: applied.appliedRevision }) })
    expect(undo.success).toBe(false)
    expect(useDocumentStore.getState().title).toBe("Revised report")
    service.dispose()
  })

  it("keeps failed-save edits recoverable and never reapplies an identical operation", async () => {
    storage.save.mockRejectedValue(new DocumentStorageError("Access denied", { status: 403 }))
    const { editor, service, request } = setup()
    let first!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { first = await service.execute("applyDocumentChanges", request) })
    expect(first).toMatchObject({ success: false, applied: true, saved: false })
    const batches = editor.history.undos.length
    let repeated!: Awaited<ReturnType<typeof service.execute>>
    await act(async () => { repeated = await service.execute("applyDocumentChanges", request) })
    expect(repeated).toEqual(first)
    expect(editor.history.undos).toHaveLength(batches)
    expect(editor.children[0].children).toEqual([{ text: "Revised introduction", bold: true }])
    expect(useDocumentStore.getState().saveStatus).toBe("error")
    service.dispose()
  })
})
