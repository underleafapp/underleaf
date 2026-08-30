import { describe, expect, it } from "vitest"
import { validateDocument } from "./document-validation"

const document = {
  version: 2,
  schemaRevision: 2,
  id: "draft-1",
  title: "Native",
  content: [{ id: "node-1", type: "p", children: [{ text: "Hello", bold: true }] }],
  variables: [],
  publishing: {},
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

describe("V2 document validation", () => {
  it("accepts native Plate content and preserves plugin fields", () => {
    const result = validateDocument(document)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.content[0].children[0]).toMatchObject({ text: "Hello", bold: true })
  })

  it("rejects V1 payloads, malformed descendants, and duplicate IDs", () => {
    expect(validateDocument({ blocks: [], version: 1 }).success).toBe(false)
    expect(validateDocument({ ...document, content: [{ id: "node-1", type: "p", children: [{ children: "bad" }] }] }).success).toBe(false)
    expect(validateDocument({ ...document, content: [document.content[0], { ...document.content[0] }] }).success).toBe(false)
  })
})
