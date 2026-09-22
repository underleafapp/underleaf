import { describe, expect, it } from "vitest"
import type { Value } from "platejs"

import { canonicalizeForCodec, documentIrToPlateValue } from "./document-ir"

describe("document IR adversarial codec regressions", () => {
  it("preserves merged, styled table cells and their nested block content", () => {
    const source = [{
      id: "table",
      type: "table",
      colSizes: [120, 240],
      children: [{
        id: "row",
        type: "table_row",
        height: 36,
        children: [{
          id: "merged-header",
          type: "table_header_cell",
          colSpan: 2,
          rowSpan: 2,
          align: "center",
          backgroundColor: "#fef3c7",
          children: [{ id: "cell-paragraph", type: "p", children: [{ text: "Merged heading", bold: true }] }],
        }],
      }],
    }] as Value

    expect(canonicalizeForCodec(source)).toEqual(source)
  })

  it("preserves every blockquote child instead of retaining only the first paragraph", () => {
    const source = [{
      id: "quote",
      type: "blockquote",
      cite: "https://example.test/source",
      children: [
        { id: "first", type: "p", children: [{ text: "First line" }] },
        { id: "second", type: "p", children: [{ text: "Second line" }] },
        { id: "nested", type: "blockquote", children: [{ id: "nested-p", type: "p", children: [{ text: "Nested" }] }] },
      ],
    }] as Value

    expect(canonicalizeForCodec(source)).toEqual(source)
  })

  it("wraps codec-originated inline quote content in a paragraph", () => {
    const value = documentIrToPlateValue([{
      kind: "blockquote",
      id: "imported-quote",
      children: [{ kind: "text", text: "Imported quote" }],
    }])

    expect(value).toEqual([{
      id: "imported-quote",
      type: "blockquote",
      children: [{ id: "imported-quote-text", type: "p", children: [{ text: "Imported quote" }] }],
    }])
  })
})
