import { describe, expect, it } from "vitest"
import type { PlateEditor } from "platejs/react"
import { createPlateEditor } from "platejs/react"

import { insertionAfterCurrentTopLevelBlock, setBlockType } from "./transforms"

describe("insertionAfterCurrentTopLevelBlock", () => {
  it("anchors custom and page-break insertions after the current top-level block", () => {
    const editor = {
      api: { block: () => [{ id: "middle" }, [1]] },
    } as unknown as PlateEditor

    expect(insertionAfterCurrentTopLevelBlock(editor)).toEqual({ afterId: "middle" })
  })

  it("does not pass an invalid nested anchor to the top-level document command", () => {
    const editor = {
      api: { block: () => [{ id: "cell-paragraph" }, [0, 0, 0]] },
    } as unknown as PlateEditor

    expect(insertionAfterCurrentTopLevelBlock(editor)).toEqual({})
  })
})

it("turns a selection across paragraphs in a quote into text", () => {
  const paragraphs = ["First", "Second"].map((text) => ({ type: "p", id: text, children: [{ text }] }))
  const editor = createPlateEditor({ value: [{ type: "blockquote", id: "quote", children: paragraphs }] })
  editor.tf.select({ anchor: { path: [0, 0, 0], offset: 0 }, focus: { path: [0, 1, 0], offset: 6 } })

  setBlockType(editor, "p")

  expect(editor.children).toEqual(paragraphs)
})
