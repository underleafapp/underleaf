import { afterEach, describe, expect, it } from "vitest"
import * as Y from "yjs"
import { createPlateEditor } from "platejs/react"
import { YjsEditor, withYHistory, withYjs } from "@slate-yjs/core"
import { contentRoot, createDocumentYDoc } from "@underleaf/live-room/document"
import { sampleDocument } from "@underleaf/live-room/test-fixtures"
import { useDocumentStore } from "@/editor/document/store"
import { bindMetadata } from "./use-live-room"

type BoundEditor = ReturnType<typeof createPlateEditor> & YjsEditor & { undoManager: Y.UndoManager }

describe("undo in a file's room", () => {
  let cleanup: (() => void) | undefined
  afterEach(() => { cleanup?.(); cleanup = undefined })

  it("brings back a removed cover page, and its logo, with the editor's undo", () => {
    const document = sampleDocument()
    const ydoc = createDocumentYDoc({ ...document, publishing: { ...document.publishing, coverPage: { enabled: true, title: "Report", logo: "data:image/png;base64,AAAA" } } })
    const editor = withYHistory(withYjs(createPlateEditor({ value: [] }) as never, contentRoot(ydoc), { autoConnect: false })) as unknown as BoundEditor
    YjsEditor.connect(editor)
    const unbind = bindMetadata(ydoc, editor.undoManager)
    cleanup = () => { unbind(); YjsEditor.disconnect(editor) }
    expect((useDocumentStore.getState().publishing.coverPage as { logo?: string }).logo).toBe("data:image/png;base64,AAAA")

    useDocumentStore.getState().setPublishing((previous) => ({ ...previous, coverPage: { ...previous.coverPage, logo: undefined } }))
    editor.undoManager.stopCapturing()
    useDocumentStore.getState().setPublishing((previous) => ({ ...previous, coverPage: { ...previous.coverPage, enabled: false } }))
    expect((useDocumentStore.getState().publishing.coverPage as { enabled?: boolean }).enabled).toBe(false)

    editor.undo()
    expect((useDocumentStore.getState().publishing.coverPage as { enabled?: boolean }).enabled).toBe(true)
    expect((useDocumentStore.getState().publishing.coverPage as { logo?: string }).logo).toBeUndefined()
    editor.undo()
    expect((useDocumentStore.getState().publishing.coverPage as { logo?: string }).logo).toBe("data:image/png;base64,AAAA")
    editor.redo()
    expect((useDocumentStore.getState().publishing.coverPage as { logo?: string }).logo).toBeUndefined()
  })
})
