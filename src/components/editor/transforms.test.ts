import { describe, expect, it } from "vitest"
import type { PlateEditor } from "platejs/react"

import { insertionAfterCurrentTopLevelBlock } from "./transforms"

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
