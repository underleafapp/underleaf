import { describe, expect, it } from "vitest"
import { createPlateEditor } from "platejs/react"

import { NODE_ID_OPTIONS } from "./node-id-options"

const ids = (editor: { children: unknown[] }) => (editor.children as { id?: string }[]).map((n) => n.id)

describe("block ids across undo and redo", () => {
  it("a split paragraph keeps its ids when the split is undone and redone", () => {
    const editor = createPlateEditor({ nodeId: NODE_ID_OPTIONS, value: [{ type: "p", id: "a", children: [{ text: "one two" }] }] })
    editor.tf.select({ path: [0, 0], offset: 3 })
    editor.tf.splitNodes({ always: true })
    const split = ids(editor)
    expect(split[0]).toBe("a")
    expect(split[1]).toBeTruthy()
    expect(split[1]).not.toBe("a")
    editor.undo()
    expect(ids(editor)).toEqual(["a"])
    editor.redo()
    expect(ids(editor)).toEqual(split)
  })

  it("two paragraphs joined by Backspace come apart with their ids on undo", () => {
    const editor = createPlateEditor({ nodeId: NODE_ID_OPTIONS, value: [{ type: "p", id: "a", children: [{ text: "one" }] }, { type: "p", id: "b", children: [{ text: "two" }] }] })
    editor.tf.mergeNodes({ at: [1] })
    expect(ids(editor)).toEqual(["a"])
    editor.undo()
    expect(ids(editor)).toEqual(["a", "b"])
    editor.redo()
    editor.undo()
    expect(ids(editor)).toEqual(["a", "b"])
  })

  it("a removed block comes back with its id", () => {
    const editor = createPlateEditor({ nodeId: NODE_ID_OPTIONS, value: [{ type: "p", id: "a", children: [{ text: "one" }] }, { type: "p", id: "b", children: [{ text: "two" }] }] })
    editor.tf.removeNodes({ at: [1] })
    editor.undo()
    expect(ids(editor)).toEqual(["a", "b"])
    editor.redo()
    editor.undo()
    expect(ids(editor)).toEqual(["a", "b"])
  })
})
