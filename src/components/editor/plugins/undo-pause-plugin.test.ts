import { describe, expect, it } from "vitest"
import { createPlateEditor } from "platejs/react"

import { UndoPausePlugin } from "./undo-pause-plugin"

describe("undo steps", () => {
  it("a run of typing in an equation's box is one undo step", () => {
    const editor = createPlateEditor({
      plugins: [UndoPausePlugin],
      value: [{ type: "equation", id: "e", texExpression: "", children: [{ text: "" }] }],
    })
    for (const tex of ["E", "E=", "E=m", "E=mc", "E=mc^2"]) editor.tf.setNodes({ texExpression: tex }, { at: [0] })
    expect((editor.children[0] as { texExpression: string }).texExpression).toBe("E=mc^2")
    editor.undo()
    expect((editor.children[0] as { texExpression: string }).texExpression).toBe("")
  })
})
