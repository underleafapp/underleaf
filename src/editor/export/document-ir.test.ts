import { describe, expect, it } from "vitest"

import { documentIrToPlateValue } from "./document-ir"

describe("document IR", () => {
  it("converts typed blocks to canonical Plate nodes at one boundary", () => {
    const value = documentIrToPlateValue([
      { kind: "heading", id: "heading", level: 2, children: [{ kind: "text", text: "Heading" }] },
      { kind: "list-item", id: "item", ordered: true, children: [{ kind: "text", text: "Step" }] },
      { kind: "code", id: "code", language: "ts", lines: ["const answer = 42"] },
      { kind: "table", id: "table", headers: ["Name"], rows: [["Ada"]] },
      { kind: "page-break", id: "break" },
    ])

    expect(value).toEqual([
      { id: "heading", type: "h2", children: [{ text: "Heading" }] },
      { id: "item", type: "p", listStyleType: "decimal", indent: 1, children: [{ text: "Step" }] },
      { id: "code", type: "code_block", lang: "ts", children: [{ type: "code_line", children: [{ text: "const answer = 42" }] }] },
      { id: "table", type: "table", children: [
        { type: "tr", children: [{ type: "th", children: [{ text: "Name" }] }] },
        { type: "tr", children: [{ type: "td", children: [{ text: "Ada" }] }] },
      ] },
      { id: "break", type: "pagebreak", children: [{ text: "" }] },
    ])
  })

  it("keeps transient assets opaque until the Plate adapter", () => {
    const file = new File(["png"], "figure.png", { type: "image/png" })
    const value = documentIrToPlateValue([{
      kind: "image",
      id: "figure",
      asset: { uri: "blob:preview", handle: file },
      caption: "Figure one",
    }])

    expect(value[0]).toMatchObject({
      type: "img",
      url: "blob:preview",
      preview: "blob:preview",
      file,
      caption: [{ text: "Figure one" }],
    })
  })
})

