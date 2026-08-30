import { describe, expect, it } from "vitest"
import { buildDraftPreview } from "./draft-preview"

describe("buildDraftPreview", () => {
  it("extracts bounded content from V2 Plate nodes", () => {
    const result = buildDraftPreview({
      version: 2,
      content: [
        { type: "h1", children: [{ text: "Actual title" }] },
        { type: "p", children: [{ text: "Actual paragraph" }] },
        { type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const answer = 42" }] }] },
        { type: "hr", children: [{ text: "" }] },
        { type: "p", children: [{ text: "Fifth block" }] },
        { type: "p", children: [{ text: "This sixth block is not sent" }] },
      ],
    })

    expect(result).toEqual([
      { kind: "heading", label: "Heading", text: "Actual title" },
      { kind: "body", label: "Paragraph", text: "Actual paragraph" },
      { kind: "code", label: "ts", text: "const answer = 42" },
      { kind: "divider", label: "Divider" },
      { kind: "body", label: "Paragraph", text: "Fifth block" },
    ])
  })

})
