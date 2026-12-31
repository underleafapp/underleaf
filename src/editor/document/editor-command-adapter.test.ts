import { describe, expect, it } from "vitest"
import type { Value } from "platejs"

import { insertDocumentNodes, type DocumentCommandEditorPort } from "./editor-command-adapter"
import type { DocumentContent } from "@underleaf/document-core/schema"

describe("document command editor adapter", () => {
  it("executes a real editor insertion through the typed action boundary", () => {
    const content = [
      { id: "first", type: "p", children: [{ text: "First" }] },
      { id: "last", type: "p", children: [{ text: "Last" }] },
    ] as DocumentContent
    const calls: Array<{ nodes: Value; options?: { at?: number[]; select?: boolean } }> = []
    const editor: DocumentCommandEditorPort = {
      children: content,
      tf: {
        insertNodes(nodes, options) {
          calls.push({ nodes, options })
        },
      },
    }

    expect(insertDocumentNodes(editor, [{ type: "pagebreak", children: [{ text: "" }] }], {
      afterId: "first",
      select: true,
      createId: () => "generated-pagebreak",
    })).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.options).toEqual({ at: [1], select: true })
    expect(calls[0]?.nodes).toEqual([{
      id: "generated-pagebreak",
      type: "pagebreak",
      children: [{ text: "" }],
    }])
  })

  it("does not call Plate when the current editor value is outside V2", () => {
    const invalidChildren: Value = [{ type: "p", children: [{ text: "missing id" }] }] as Value
    const calls: Value[] = []
    const editor: DocumentCommandEditorPort = {
      children: invalidChildren,
      tf: { insertNodes: (nodes) => { calls.push(nodes) } },
    }

    expect(insertDocumentNodes(editor, [{ type: "p", children: [{ text: "new" }] }])).toBe(false)
    expect(calls).toHaveLength(0)
    expect(editor.children).toBe(invalidChildren)
  })
})
