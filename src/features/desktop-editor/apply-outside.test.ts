import { beforeEach, describe, expect, it } from "vitest"
import { createPlateEditor } from "platejs/react"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { EditorDocument } from "@/lib/desktop-app"
import { applyOutsideDocument, onOutsideChange } from "./apply-outside"

const p = (id: string, text: string, type = "p") => ({ id, type, children: [{ text }] })

function doc(content: unknown[], title = "Doc"): EditorDocument {
  return { content, title, publishing: {}, variables: [] } as unknown as EditorDocument
}

describe("taking in a change made outside the editor", () => {
  beforeEach(() => resetDocumentStore())

  it("keeps the caret where the person is typing when another block changes", () => {
    const editor = createPlateEditor({ value: [p("t", "Title", "h1"), p("a", "Para A"), p("b", "Para B")] })
    editor.tf.select({ path: [2, 0], offset: 4 })
    applyOutsideDocument(editor, doc([p("t", "Title", "h1"), p("a", "Para A by the agent"), p("b", "Para B")]))
    expect(editor.selection?.anchor).toEqual({ path: [2, 0], offset: 4 })
    editor.tf.insertText("X")
    expect((editor.children[2] as { children: { text: string }[] }).children[0]!.text).toBe("ParaX B")
    expect((editor.children[0] as { children: { text: string }[] }).children[0]!.text).toBe("Title")
  })

  it("follows the caret's block when blocks are added above it, and reports the change", () => {
    const editor = createPlateEditor({ value: [p("a", "One"), p("b", "Two")] })
    editor.tf.select({ path: [1, 0], offset: 2 })
    const seen: number[] = []
    const stop = onOutsideChange((change) => seen.push(change.after.length))
    applyOutsideDocument(editor, doc([p("n", "New"), p("a", "One"), p("b", "Two")], "Renamed"))
    stop()
    expect(editor.selection?.anchor).toEqual({ path: [2, 0], offset: 2 })
    expect(seen).toEqual([3])
    expect(useDocumentStore.getState().title).toBe("Renamed")
  })

  it("moves, removes and reorders blocks to match the file", () => {
    const editor = createPlateEditor({ value: [p("a", "A"), p("b", "B"), p("c", "C")] })
    applyOutsideDocument(editor, doc([p("c", "C"), p("a", "A2")]))
    expect(editor.children.map((n) => (n as { id: string }).id)).toEqual(["c", "a"])
    expect((editor.children[1] as { children: { text: string }[] }).children[0]!.text).toBe("A2")
  })
})
