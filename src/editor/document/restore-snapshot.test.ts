import { beforeEach, describe, expect, it, vi } from "vitest"
import { createPlateEditor } from "platejs/react"

import { resetDocumentStore, useDocumentStore } from "./store"
import { BEFORE_RESTORE_LABEL, RestoreSnapshotError, restoreSnapshot } from "./restore-snapshot"
import { enableMetadataUndo } from "./apply-agent-snapshot"
import type { DocumentVersionSnapshot } from "./snapshot-repository"

const { events, saveMock } = vi.hoisted(() => ({
  events: [] as string[],
  saveMock: vi.fn(),
}))

vi.mock("./storage", () => ({
  getDocumentSnapshotKey: (filePath: string | null, id: string | null) => filePath || id || "",
  saveDocumentSnapshot: saveMock,
}))

const node = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })

function makeEditor(text: string) {
  const editor = createPlateEditor({ value: [node("current", text)] as never })
  enableMetadataUndo(editor)
  return editor
}

function snapshot(overrides: Partial<DocumentVersionSnapshot["data"]> = {}): DocumentVersionSnapshot {
  return {
    id: "snap-1",
    draftId: "doc-1",
    timestamp: 1_700_000_000_000,
    title: "Old title",
    nodeCount: 2,
    type: "auto_save",
    data: {
      content: [node("old-1", "old one"), node("old-2", "old two")] as never,
      title: "Old title",
      publishing: {},
      variables: [],
      ...overrides,
    },
  }
}

beforeEach(() => {
  events.length = 0
  saveMock.mockReset()
  saveMock.mockImplementation(async () => { events.push("saved"); return "backup-1" })
  resetDocumentStore()
  useDocumentStore.setState({ id: "doc-1", title: "Current title" })
})

describe("restoreSnapshot", () => {
  it("saves a Before restore snapshot of the current state before replacing content", async () => {
    const editor = makeEditor("current text")
    saveMock.mockImplementation(async (_key: string, data: { content: unknown[] }) => {
      events.push(`saved:${JSON.stringify(data.content).includes("current text")}`)
      // Content must still be the current document while the backup is written.
      expect(JSON.stringify(editor.children)).toContain("current text")
      return "backup-1"
    })

    await restoreSnapshot(editor, snapshot())

    expect(events).toEqual(["saved:true"])
    expect(saveMock).toHaveBeenCalledWith(
      "doc-1",
      expect.objectContaining({ title: "Current title" }),
      { type: "manual_save", label: BEFORE_RESTORE_LABEL },
    )
    expect(JSON.stringify(editor.children)).toContain("old two")
    expect(useDocumentStore.getState().title).toBe("Old title")
  })

  it("replaces content and metadata as a single undoable step", async () => {
    const editor = makeEditor("current text")
    const revisionBefore = useDocumentStore.getState().globalRevision

    await restoreSnapshot(editor, snapshot({ title: "Restored", publishing: { fontFamily: "inter" } as never }))

    expect(editor.children).toHaveLength(2)
    expect(useDocumentStore.getState().title).toBe("Restored")
    expect(useDocumentStore.getState().globalRevision).toBeGreaterThan(revisionBefore)

    editor.undo()
    expect(editor.children).toHaveLength(1)
    expect(JSON.stringify(editor.children)).toContain("current text")
    expect(useDocumentStore.getState().title).toBe("Current title")
  })

  it("strips transient editor nodes from the pre-restore snapshot", async () => {
    const editor = createPlateEditor({
      value: [{ id: "a", type: "p", children: [{ text: "x" }, { type: "slash_input", children: [{ text: "/" }] }, { text: "" }] }] as never,
    })
    await restoreSnapshot(editor, snapshot())
    expect(JSON.stringify(saveMock.mock.calls[0][1])).not.toContain("slash_input")
  })

  it("refuses a corrupted snapshot without saving or touching the document", async () => {
    const editor = makeEditor("current text")
    const corrupted = snapshot({ content: [{ type: "p" }, "nope"] as never })

    await expect(restoreSnapshot(editor, corrupted)).rejects.toMatchObject({ reason: "corrupted" })
    expect(saveMock).not.toHaveBeenCalled()
    expect(JSON.stringify(editor.children)).toContain("current text")
    expect(useDocumentStore.getState().title).toBe("Current title")
  })

  it("does not replace content when the pre-restore snapshot cannot be saved", async () => {
    const editor = makeEditor("current text")
    saveMock.mockResolvedValue("")

    const error = await restoreSnapshot(editor, snapshot()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RestoreSnapshotError)
    expect((error as RestoreSnapshotError).reason).toBe("backup-failed")
    expect(JSON.stringify(editor.children)).toContain("current text")
  })

  it("refuses while editing is locked", async () => {
    const editor = makeEditor("current text")
    useDocumentStore.setState({ isMutationLocked: true })
    await expect(restoreSnapshot(editor, snapshot())).rejects.toMatchObject({ reason: "locked" })
    expect(saveMock).not.toHaveBeenCalled()
  })
})
