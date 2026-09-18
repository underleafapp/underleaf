import { describe, expect, it } from "vitest"

import { stripTransientEditorNodes, toDocumentContent } from "./document-persistence-utils"

describe("transient editor nodes", () => {
  it("removes active slash inputs without mutating the live Plate tree", () => {
    const liveValue = [{
      id: "paragraph-1",
      type: "p",
      children: [
        { text: "before " },
        { id: "slash-1", type: "slash_input", children: [{ text: "" }] },
        { text: "after" },
      ],
    }]

    const cleaned = stripTransientEditorNodes(liveValue)

    expect(cleaned).toEqual([{
      id: "paragraph-1",
      type: "p",
      children: [{ text: "before " }, { text: "after" }],
    }])
    expect(liveValue[0].children).toHaveLength(3)
    expect(toDocumentContent(liveValue)).toEqual(cleaned)
  })
})
