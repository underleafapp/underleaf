import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { createPlateEditor } from "platejs/react"
import { YjsEditor, withYHistory, withYjs } from "@slate-yjs/core"
import { contentRoot, createDocumentYDoc, readContent } from "@underleaf/live-room/document"
import { sampleDocument } from "@underleaf/live-room/test-fixtures"

describe("Plate bound to a room Y.Doc", () => {
  it("mirrors local edits into Yjs and remote updates into Plate, with local-only undo", async () => {
    const document = sampleDocument()
    const room = createDocumentYDoc(document)
    const local = new Y.Doc()
    Y.applyUpdate(local, Y.encodeStateAsUpdate(room))
    const editor = withYHistory(withYjs(createPlateEditor({ value: [{ type: "p", children: [{ text: "stale" }] }] }) as never, contentRoot(local), { autoConnect: false })) as unknown as ReturnType<typeof createPlateEditor> & YjsEditor
    YjsEditor.connect(editor)
    expect(editor.children).toEqual(document.content)

    editor.tf.insertText("Typed ", { at: { path: [1, 0], offset: 0 } })
    await Promise.resolve()
    expect((readContent(local)[1] as { children: { text: string }[] }).children[0]!.text).toBe("Typed Hello ")

    // A remote change (for example an agent) arrives.
    const remote = new Y.Doc()
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(local))
    ;(contentRoot(remote).toDelta() as { insert: Y.XmlText }[])[2]!.insert.insert(0, "Agent ")
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote, Y.encodeStateVector(local)))
    expect((editor.children[2] as { children: { text: string }[] }).children[0]!.text).toBe("Agent Second paragraph")

    // Undo reverts only the local edit.
    editor.undo()
    await Promise.resolve()
    expect((editor.children[1] as { children: { text: string }[] }).children[0]!.text).toBe("Hello ")
    expect((editor.children[2] as { children: { text: string }[] }).children[0]!.text).toBe("Agent Second paragraph")
    YjsEditor.disconnect(editor)
  })
})
