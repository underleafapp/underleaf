import { describe, expect, it } from "vitest"
import { applyNativeDocumentOperations, type NativeDocumentState } from "./operations"
import { createBlankDocument } from "./create"
import { CANONICAL_ELEMENT_TYPES, nativeElementSchemaDescription } from "./schema"
import { RETIRED_ELEMENT_TYPES, nodeExample } from "./node-examples"

const INLINE = new Set(["a", "inline_equation", "ref", "cite", "footnoteReference", "date"])
const PARTS = new Set(["code_line", "code_syntax", "tr", "td", "th", "table_row", "table_cell", "table_header_cell", "column", "li", "lic", "footnoteInput", "footnote", "placeholder"])

function base(): NativeDocumentState {
  const blank = createBlankDocument("Examples", { id: "doc", createdAt: "2026-11-29T00:00:00.000Z" })
  return { content: [], title: blank.title, publishing: blank.publishing, variables: [] }
}

describe("node_schema examples", () => {
  it("hides the retired blocks", () => {
    for (const type of RETIRED_ELEMENT_TYPES) expect(nativeElementSchemaDescription(type)).toBeNull()
  })

  it("gives every other block a complete example the engine accepts as written", () => {
    for (const type of CANONICAL_ELEMENT_TYPES) {
      if (RETIRED_ELEMENT_TYPES.has(type) || PARTS.has(type)) continue
      const example = nodeExample(type)
      expect(example.type).toBe(type)
      const node = INLINE.has(type) ? { id: "host", type: "p", children: [{ text: "See " }, example, { text: "." }] } : example
      const result = applyNativeDocumentOperations(base(), [{ name: "insertNodes", args: { nodes: [node] } }])
      expect(result.success, `${type}: ${result.success ? "" : result.error}`).toBe(true)
      expect(nativeElementSchemaDescription(type)?.example).toEqual(example)
    }
  })

  it("explains how to write the blocks agents reach for", () => {
    for (const type of ["callout", "column_group", "toc", "pagebreak", "date", "theorem", "table"]) {
      expect(nativeElementSchemaDescription(type)?.note).toBeTruthy()
    }
  })
})
