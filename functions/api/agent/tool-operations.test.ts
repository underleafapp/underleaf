import { describe, expect, it } from "vitest"
import { applyDocumentOperation, generateDocumentOperation, type ToolDocumentState } from "./tool-operations"

const node = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const state = (): ToolDocumentState => ({
  content: [node("a", "A"), node("b", "B")],
  title: "Document",
  publishing: { pageNumbers: true },
  variables: [],
})

describe("pure agent document operations", () => {
  it("generates without mutating, then applies through one validated state boundary", () => {
    const current = state()
    const generated = generateDocumentOperation("insertNodes", { nodes: [node("c", "C")], beforeId: "b" }, current)
    expect(generated.success).toBe(true)
    expect(current.content.map((item) => item.id)).toEqual(["a", "b"])
    if (!generated.success) return

    const applied = applyDocumentOperation(current, generated.operation)
    expect(applied.success).toBe(true)
    expect(current.content.map((item) => item.id)).toEqual(["a", "b"])
    if (applied.success) expect(applied.state.content.map((item) => item.id)).toEqual(["a", "c", "b"])
  })

  it("rejects invalid operations before a persistence state can be produced", () => {
    const current = state()
    const before = structuredClone(current)
    const generated = generateDocumentOperation("removeNodes", { nodeIds: ["missing"] }, current)
    expect(generated).toMatchObject({ success: false })
    expect(current).toEqual(before)
  })

  it("enforces an authorization boundary for document mutations", () => {
    const current = state()
    const result = generateDocumentOperation("setTitle", { title: "Nope" }, current, { allowDocumentMutation: false })
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("not authorized") })
    expect(current.title).toBe("Document")
  })

  it("rejects a forged operation that would violate the native document schema", () => {
    const current = state()
    const applied = applyDocumentOperation(current, {
      type: "insertNodes",
      nodes: [node("a", "duplicate")],
    })
    expect(applied.success).toBe(false)
    expect(current.content.map((item) => item.id)).toEqual(["a", "b"])
  })
})
