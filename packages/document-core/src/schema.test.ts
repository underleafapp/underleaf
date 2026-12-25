import { describe, expect, it } from "vitest"
import * as canonicalSchema from "./schema"

const documentBase = {
  version: 2,
  schemaRevision: 2,
  id: "native-document",
  title: "Native document",
  variables: [],
  publishing: {},
  createdAt: "2026-10-11T00:00:00.000Z",
  updatedAt: "2026-10-11T00:00:00.000Z",
}

describe("canonical document schema", () => {
  it.each([
    {
      id: "drawing",
      node: { id: "drawing", type: "drawing", strokes: [], children: [{ text: "" }] },
      invalidNode: { id: "drawing", type: "drawing", strokes: [{ id: "bad" }], children: [{ text: "" }] },
    },
    {
      id: "mermaid",
      node: { id: "mermaid", type: "mermaid", source: "graph TD; A-->B", children: [{ text: "" }] },
      invalidNode: { id: "mermaid", type: "mermaid", theme: "unknown", children: [{ text: "" }] },
    },
    {
      id: "chart",
      node: { id: "chart", type: "barchart", labels: ["A"], datasets: [{ data: [1] }], children: [{ text: "" }] },
      invalidNode: { id: "chart", type: "barchart", labels: [1], datasets: [], children: [{ text: "" }] },
    },
  ])("validates $id custom nodes identically ", ({ node, invalidNode }) => {
    const validDocument = { ...documentBase, content: [node] }
    const invalidDocument = { ...documentBase, content: [invalidNode] }

    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(validDocument).success).toBe(true)
    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(invalidDocument).success).toBe(false)
  })

  it("rejects duplicate nested IDs", () => {
    const forgedDocument = {
      ...documentBase,
      content: [{
        id: "parent",
        type: "p",
        children: [{ id: "nested", type: "a", url: "https://example.test", children: [{ id: "nested", text: "collision" }] }],
      }],
    }

    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(forgedDocument).success).toBe(false)
  })

})
