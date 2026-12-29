import { beforeEach, describe, expect, it } from "vitest"
import { createPlateEditor } from "platejs/react"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import type { EditorDocument } from "@/lib/desktop-app"
import { applyOutsideDocument, mapOffset, onOutsideChange } from "./apply-outside"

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

  it("leaves a block with an open slash menu alone when the file differs only by the menu", () => {
    const slash = { id: "b", type: "p", children: [{ text: "Body " }, { type: "slash_input", children: [{ text: "" }] }, { text: "" }] }
    const editor = createPlateEditor({ value: [p("a", "Para A"), slash] })
    editor.tf.select({ path: [1, 1, 0], offset: 0 })
    // The editor's own save, read back from the file: the menu is not stored. Another block did change.
    applyOutsideDocument(editor, doc([p("a", "Para A by the agent"), p("b", "Body ")]))
    expect(editor.children[1]).toEqual(slash)
    expect(editor.selection?.anchor).toEqual({ path: [1, 1, 0], offset: 0 })
    expect((editor.children[0] as { children: { text: string }[] }).children[0]!.text).toBe("Para A by the agent")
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

  it("keeps typing in place when another program writes to the same paragraph", () => {
    const editor = createPlateEditor({ value: [p("a", "Para A. T0 T1")] })
    editor.tf.select({ path: [0, 0], offset: 13 })
    applyOutsideDocument(editor, doc([p("a", "CLIFRONT Para A. T0 T1")]))
    editor.tf.insertText(" T2")
    expect((editor.children[0] as { children: { text: string }[] }).children[0]!.text).toBe("CLIFRONT Para A. T0 T1 T2")
  })

  it("reconciles mixed deletions, insertions, moves, edits, and id-less blocks accurately", () => {
    const editor = createPlateEditor({
      value: [p("a", "A"), p("b", "B"), { type: "p", children: [{ text: "no-id-1" }] }, p("c", "C"), p("d", "D"), p("e", "E")],
    })
    applyOutsideDocument(
      editor,
      doc([
        p("x", "X"),
        p("e", "E-edited"),
        p("b", "B"),
        { type: "p", children: [{ text: "no-id-1-edited" }] },
        p("y", "Y"),
        p("c", "C"),
      ]),
    )
    expect(editor.children.map((n) => (n as { id?: string }).id ?? null)).toEqual(["x", "e", "b", null, "y", "c"])
    expect(editor.children.map((n) => (n as { children: { text: string }[] }).children[0]!.text)).toEqual([
      "X",
      "E-edited",
      "B",
      "no-id-1-edited",
      "Y",
      "C",
    ])
  })

  it("maps an offset across text added or removed around it", () => {
    expect(mapOffset("abc", "Xabc", 3)).toBe(4)
    expect(mapOffset("abc", "abcX", 3)).toBe(3)
    expect(mapOffset("abc", "abc", 2)).toBe(2)
    expect(mapOffset("hello world", "hello", 11)).toBe(5)
    expect(mapOffset("one two", "one 2 two", 7)).toBe(9)
    expect(mapOffset("one two", "one 2 two", 2)).toBe(2)
  })
})

describe("Undo after a change made outside the editor", () => {
  beforeEach(() => resetDocumentStore())
  const texts = (editor: ReturnType<typeof createPlateEditor>) => editor.children.map((n) => (n as { children: { text: string }[] }).children[0]!.text)

  it("steps back through the person's own typing, not the other program's change", () => {
    const editor = createPlateEditor({ value: [p("a", "Para A"), p("b", "Para B")] })
    editor.tf.select({ path: [0, 0], offset: 6 })
    editor.tf.insertText(" mine")
    applyOutsideDocument(editor, doc([p("n", "New first"), p("a", "Para A mine"), p("b", "Para B by the agent")]))
    editor.undo()
    expect(texts(editor)).toEqual(["New first", "Para A", "Para B by the agent"])
    editor.redo()
    expect(texts(editor)).toEqual(["New first", "Para A mine", "Para B by the agent"])
  })

  it("drops undo steps in a block the other program rewrote rather than undo the wrong text", () => {
    const editor = createPlateEditor({ value: [p("a", "Para A"), p("b", "Para B")] })
    editor.tf.select({ path: [1, 0], offset: 6 })
    editor.tf.insertText(" X")
    applyOutsideDocument(editor, doc([p("a", "Para A"), p("b", "Agent Para B X")]))
    editor.undo()
    expect(texts(editor)).toEqual(["Para A", "Agent Para B X"])
  })

  it("keeps Enter and Backspace undoable around blocks added above", () => {
    const editor = createPlateEditor({ value: [p("a", "One two"), p("b", "Three")] })
    editor.tf.select({ path: [1, 0], offset: 5 })
    editor.tf.insertBreak()
    editor.tf.insertText("Four")
    applyOutsideDocument(editor, doc([p("z", "Top"), ...editor.children as never[]]))
    editor.undo()
    editor.undo()
    expect(texts(editor)).toEqual(["Top", "One two", "Three"])
  })

  it("preserves redo across unrelated outside changes", () => {
    const editor = createPlateEditor({ value: [p("a", "Para A"), p("b", "Para B")] })
    editor.tf.select({ path: [0, 0], offset: 6 })
    editor.tf.insertText(" mine")
    editor.undo()
    expect(texts(editor)).toEqual(["Para A", "Para B"])
    applyOutsideDocument(editor, doc([p("n", "Header"), p("a", "Para A"), p("b", "Para B by the agent")]))
    editor.redo()
    expect(texts(editor)).toEqual(["Header", "Para A mine", "Para B by the agent"])
  })
})
