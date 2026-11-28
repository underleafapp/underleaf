import { describe, expect, it } from "vitest"
import * as canonicalSchema from "./schema"
import * as compatibilitySchema from "../../../src/contracts/document/schema"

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

describe("canonical document schema compatibility", () => {
  it("keeps the former source import path on the same schema implementation", () => {
    expect(compatibilitySchema.UNDERLEAF_DOCUMENT_SCHEMA).toBe(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA)
    expect(compatibilitySchema.CONTENT_SCHEMA).toBe(canonicalSchema.CONTENT_SCHEMA)
    expect(compatibilitySchema.DRAWING_NODE_DATA_SCHEMA).toBe(canonicalSchema.DRAWING_NODE_DATA_SCHEMA)
    expect(compatibilitySchema.findDuplicateNodeIds).toBe(canonicalSchema.findDuplicateNodeIds)
    expect(compatibilitySchema.MAX_CONTENT_NODE_COUNT).toBe(canonicalSchema.MAX_CONTENT_NODE_COUNT)
  })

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
  ])("validates $id custom nodes identically through both import paths", ({ node, invalidNode }) => {
    const validDocument = { ...documentBase, content: [node] }
    const invalidDocument = { ...documentBase, content: [invalidNode] }

    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(validDocument).success).toBe(true)
    expect(compatibilitySchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(validDocument).success).toBe(true)
    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(invalidDocument).success).toBe(false)
    expect(compatibilitySchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(invalidDocument).success).toBe(false)
  })

  it("rejects duplicate nested IDs through both import paths", () => {
    const forgedDocument = {
      ...documentBase,
      content: [{
        id: "parent",
        type: "p",
        children: [{ id: "nested", type: "a", url: "https://example.test", children: [{ id: "nested", text: "collision" }] }],
      }],
    }

    expect(canonicalSchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(forgedDocument).success).toBe(false)
    expect(compatibilitySchema.UNDERLEAF_DOCUMENT_SCHEMA.safeParse(forgedDocument).success).toBe(false)
  })

  it("publishes type-specific schemas and editable-property constraints for native nodes", () => {
    const chart = canonicalSchema.nativeElementSchemaDescription("barchart")
    expect(chart?.schema).toMatchObject({
      type: "object",
      properties: {
        type: { const: "barchart" },
        labels: { type: "array", items: { type: "string" } },
        datasets: { type: "array", items: { type: "object", properties: { data: { type: "array", items: { type: "number" } } } } },
      },
      required: ["id", "type", "children", "labels", "datasets"],
    })
    expect(chart?.example).toMatchObject({ id: "node-id", type: "barchart", chartType: "bar", labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "2026", data: [12, 19, 15] }] })
    expect(chart?.editableProperties).toMatchObject({
      labels: { type: "array", items: { type: "string" } },
      datasets: { type: "array", items: { type: "object", properties: { data: { type: "array", items: { type: "number" } } } } },
      caption: { anyOf: [{ type: "string" }, { type: "array", items: {} }] },
    })

    const equation = canonicalSchema.nativeElementSchemaDescription("equation")
    expect(equation?.schema).toMatchObject({ properties: { texExpression: { type: "string" } }, required: ["id", "type", "children", "texExpression"] })
    expect(canonicalSchema.nativeElementSchemaDescription("unknown-node")).toBeNull()
  })
})
