import { afterEach, describe, expect, it, vi } from "vitest"
import { createPlateEditor } from "platejs/react"

import { enableMetadataUndo } from "./apply-agent-snapshot"
import { quietly, trackSettingsUndo } from "./settings-undo"
import { useDocumentStore } from "./store"

describe("undoing the document's settings", () => {
  afterEach(() => vi.useRealTimers())

  it("Cmd+Z takes back a settings change, in order with typing, and redo puts it back", () => {
    vi.useFakeTimers()
    const editor = createPlateEditor({ value: [{ type: "p", id: "a", children: [{ text: "one" }] }] })
    enableMetadataUndo(editor)
    useDocumentStore.setState({ publishing: { fontSize: 11 } as never })
    const stop = trackSettingsUndo(editor)
    editor.tf.insertText(" two", { at: { path: [0, 0], offset: 3 } })
    vi.advanceTimersByTime(1000)
    useDocumentStore.getState().setPublishing({ fontSize: 12 } as never)
    useDocumentStore.getState().setPublishing({ fontSize: 13 } as never)
    expect(useDocumentStore.getState().publishing).toMatchObject({ fontSize: 13 })
    editor.undo()
    expect(useDocumentStore.getState().publishing).toMatchObject({ fontSize: 11 })
    expect(editor.api.string([])).toBe("one two")
    editor.undo()
    expect(editor.api.string([])).toBe("one")
    editor.redo()
    editor.redo()
    expect(useDocumentStore.getState().publishing).toMatchObject({ fontSize: 13 })
    stop()
  })

  it("changes made quietly (an outside write) are not undo steps", () => {
    const editor = createPlateEditor({ value: [{ type: "p", id: "a", children: [{ text: "one" }] }] })
    enableMetadataUndo(editor)
    const stop = trackSettingsUndo(editor)
    const before = editor.history.undos.length
    quietly(() => useDocumentStore.getState().setTitle("From outside"))
    expect(editor.history.undos.length).toBe(before)
    stop()
  })
})
