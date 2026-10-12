import { beforeEach, describe, expect, it } from "vitest"
import { createPlateEditor, type PlateEditor } from "platejs/react"
import { applyAgentSnapshot, enableMetadataUndo } from "./apply-agent-snapshot"
import { resetDocumentStore, useDocumentStore } from "./store"
import type { UnderleafDocument } from "./schema"

function createTestEditor(initialChildren: PlateEditor["children"]): PlateEditor {
  return createPlateEditor({
    value: initialChildren.length > 0 ? initialChildren : [{ type: "p", children: [{ text: "" }] }],
  })
}

describe("document transaction with metadata undo/redo", () => {
  beforeEach(() => {
    resetDocumentStore()
  })

  it("applies snapshot and tags undo batch with metadata delta", () => {
    const initialContent = [{ id: "n-1", type: "p", children: [{ text: "Initial text" }] }]
    const editor = createTestEditor(initialContent)

    useDocumentStore.getState().setTitle("Initial Title")
    useDocumentStore.getState().setPublishing({ fontSize: "11pt" })
    useDocumentStore.getState().setVariables([{ name: "author", value: "Alice" }])

    const snapshot: UnderleafDocument = {
      title: "Agent Updated Title",
      content: [{ id: "n-2", type: "p", children: [{ text: "Agent updated text" }] }],
      publishing: { fontSize: "12pt" },
      variables: [{ name: "author", value: "Bob" }],
    }

    applyAgentSnapshot(editor, snapshot, { cloudVersion: 5 })

    // Editor content mutated
    expect(editor.children).toEqual(snapshot.content)

    // Store mutated
    expect(useDocumentStore.getState().title).toBe("Agent Updated Title")
    expect(useDocumentStore.getState().publishing).toEqual({ fontSize: "12pt" })
    expect(useDocumentStore.getState().variables).toEqual([{ name: "author", value: "Bob" }])
    expect(useDocumentStore.getState().cloudVersion).toBe(5)

    // History contains single batch with metadata
    const history = editor.history
    expect(history.undos).toHaveLength(1)
    expect(history.undos[0]).toMatchObject({ metadataUndo: {
      before: {
        title: "Initial Title",
        publishing: { fontSize: "11pt" },
        variables: [{ name: "author", value: "Alice" }],
      },
      after: {
        title: "Agent Updated Title",
        publishing: { fontSize: "12pt" },
        variables: [{ name: "author", value: "Bob" }],
      },
    } })
  })

  it("atomically undoes and redoes both content and metadata in a single step", () => {
    const initialContent = [{ id: "n-1", type: "p", children: [{ text: "Initial" }] }]
    const editor = createTestEditor(initialContent)

    useDocumentStore.getState().setTitle("Version 1")
    useDocumentStore.getState().setPublishing({ fontFamily: "Times" })
    useDocumentStore.getState().setVariables([])

    const snapshot: UnderleafDocument = {
      title: "Version 2",
      content: [{ id: "n-2", type: "p", children: [{ text: "Mutated by AI" }] }],
      publishing: { fontFamily: "Arial" },
      variables: [{ name: "rev", value: "2" }],
    }

    applyAgentSnapshot(editor, snapshot)

    expect(editor.children).toEqual(snapshot.content)
    expect(useDocumentStore.getState().title).toBe("Version 2")

    // Undo: should revert content AND metadata in one call
    editor.undo()

    expect(editor.children).toEqual(initialContent)
    expect(useDocumentStore.getState().title).toBe("Version 1")
    expect(useDocumentStore.getState().publishing).toEqual({ fontFamily: "Times" })
    expect(useDocumentStore.getState().variables).toEqual([])

    // Redo: should reapply content AND metadata in one call
    editor.redo()

    expect(editor.children).toEqual(snapshot.content)
    expect(useDocumentStore.getState().title).toBe("Version 2")
    expect(useDocumentStore.getState().publishing).toEqual({ fontFamily: "Arial" })
    expect(useDocumentStore.getState().variables).toEqual([{ name: "rev", value: "2" }])
  })

  it("blocks undo and redo when isMutationLocked is true", () => {
    const initialContent = [{ id: "n-1", type: "p", children: [{ text: "Initial" }] }]
    const editor = createTestEditor(initialContent)

    useDocumentStore.getState().setTitle("Version 1")

    const snapshot: UnderleafDocument = {
      title: "Version 2",
      content: [{ id: "n-2", type: "p", children: [{ text: "Mutated" }] }],
      publishing: {},
      variables: [],
    }

    applyAgentSnapshot(editor, snapshot)
    expect(useDocumentStore.getState().title).toBe("Version 2")

    // Lock mutations
    useDocumentStore.getState().setMutationLocked(true)

    // Undo should be blocked
    editor.undo()
    expect(useDocumentStore.getState().title).toBe("Version 2")
    expect(editor.children).toEqual(snapshot.content)

    // Unlock mutations
    useDocumentStore.getState().setMutationLocked(false)

    // Undo should now succeed
    editor.undo()
    expect(useDocumentStore.getState().title).toBe("Version 1")
    expect(editor.children).toEqual(initialContent)

    // Lock again and verify redo is blocked
    useDocumentStore.getState().setMutationLocked(true)
    editor.redo()
    expect(useDocumentStore.getState().title).toBe("Version 1")
    expect(editor.children).toEqual(initialContent)
  })

  it("enableMetadataUndo is idempotent when called multiple times on the same editor", () => {
    const editor = createTestEditor([])
    const origUndo = editor.undo

    enableMetadataUndo(editor)
    const wrappedUndo1 = editor.undo
    expect(wrappedUndo1).not.toBe(origUndo)

    enableMetadataUndo(editor)
    const wrappedUndo2 = editor.undo
    expect(wrappedUndo2).toBe(wrappedUndo1)
  })

  it.each(["trashed", "deleted"] as const)("preserves content, metadata and history while the document is %s", (availability) => {
    const initialContent = [{ id: "n-1", type: "p", children: [{ text: "Initial" }] }]
    const editor = createTestEditor(initialContent)
    useDocumentStore.getState().setTitle("Initial title")
    const snapshot: UnderleafDocument = {
      title: "Changed title",
      content: [{ id: "n-2", type: "p", children: [{ text: "Changed" }] }],
      publishing: {}, variables: [],
    }
    applyAgentSnapshot(editor, snapshot)
    const undoHistory = structuredClone(editor.history)
    useDocumentStore.getState().setRemoteAvailability(availability)
    editor.undo()
    expect(editor.children).toEqual(snapshot.content)
    expect(useDocumentStore.getState().title).toBe(snapshot.title)
    expect(editor.history).toEqual(undoHistory)

    useDocumentStore.getState().setRemoteAvailability("available")
    editor.undo()
    const redoHistory = structuredClone(editor.history)
    useDocumentStore.getState().setRemoteAvailability(availability)
    editor.redo()
    expect(editor.children).toEqual(initialContent)
    expect(useDocumentStore.getState().title).toBe("Initial title")
    expect(editor.history).toEqual(redoHistory)

    useDocumentStore.getState().setRemoteAvailability("available")
    editor.redo()
    expect(editor.children).toEqual(snapshot.content)
    expect(useDocumentStore.getState().title).toBe(snapshot.title)
  })
})
