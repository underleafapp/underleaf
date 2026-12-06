import { describe, expect, it, vi } from "vitest"
import * as Y from "yjs"
import { createPlateEditor } from "platejs/react"
import { YjsEditor, withYHistory, withYjs } from "@slate-yjs/core"
import { contentRoot, createDocumentYDoc, readContent } from "@underleaf/live-room/document"
import { sampleDocument } from "@underleaf/live-room/test-fixtures"

vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return { BaseEquationPlugin: stub("equation"), BaseInlineEquationPlugin: stub("inline_equation"), MathRules: { markdown: () => [] }, insertEquation: vi.fn(), insertInlineEquation: vi.fn(), getEquationHtml: () => "" }
})
vi.mock("@platejs/math/react", async () => {
  const { createPlatePlugin } = await import("platejs/react")
  return { EquationPlugin: createPlatePlugin({ key: "equation" }), InlineEquationPlugin: createPlatePlugin({ key: "inline_equation" }), useEquationElement: () => undefined, useEquationInput: () => undefined }
})
vi.mock("react-tweet", () => ({ Tweet: () => null, EmbeddedTweet: () => null }))

import { withSafeHistory } from "./safe-history"
import { underleafEditorOptions } from "@/editor/create-editor"

const type = (editor: any, text: string) => { for (const ch of text) editor.tf.insertText(ch) }
const tick = () => new Promise((r) => setTimeout(r, 0))

describe("undo/redo with the real kit bound to a room", () => {
  it("survives typing marks, blocks and many undos", async () => {
    const room = createDocumentYDoc(sampleDocument())
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(room))
    const editor: any = createPlateEditor({ ...underleafEditorOptions(), value: [{ id: "a", type: "p", children: [{ text: "" }] }] } as never)
    withSafeHistory(withYHistory(withYjs(editor, contentRoot(doc), { autoConnect: false })))
    YjsEditor.connect(editor)
    const errors: unknown[] = []
    editor.tf.select(editor.api.end([editor.children.length - 1]))
    type(editor, "First **bold** and *italic* and `code` end.")
    editor.tf.insertBreak(); await tick()
    type(editor, "## Heading"); editor.tf.insertBreak(); await tick()
    type(editor, "Hello world"); await tick()
    type(editor, "- item"); editor.tf.insertBreak(); await tick()
    editor.tf.insertNodes({ type: "pagebreak", children: [{ text: "" }] }); await tick()
    type(editor, "```"); await tick(); type(editor, "x = 1"); await tick()
    editor.tf.insertNodes({ type: "table", children: [{ type: "tr", children: [{ type: "td", children: [{ type: "p", children: [{ text: "c" }] }] }] }] }); await tick()
    editor.tf.insertNodes({ type: "mermaid", code: "graph TD; A-->B", children: [{ text: "" }] }); await tick()
    editor.tf.insertNodes({ type: "equation", texExpression: "x", children: [{ text: "" }] }); await tick()
    type(editor, "tail with `code` here"); await tick()
    for (let i = 0; i < 40; i++) { try { editor.undo() } catch (e) { errors.push(e); break } await tick() }
    for (let i = 0; i < 40; i++) { try { editor.redo() } catch (e) { errors.push(e) } await tick() }
    expect(errors).toEqual([])
    const strip = (nodes: any): any => JSON.parse(JSON.stringify(nodes, (k, v) => (k === "id" ? undefined : v)))
    expect(strip(readContent(doc))).toEqual(strip(editor.children))
  })
})
