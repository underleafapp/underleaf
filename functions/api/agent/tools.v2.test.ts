import { describe, expect, it } from "vitest"
import { executeTool } from "./tools"
import type { Session } from "./types"

const node = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })
const session = (): Session => ({
  id: "session-1",
  messages: [],
  content: [node("a", "A"), node("b", "B"), node("c", "C")],
  title: "Document",
  publishing: { pageNumbers: true },
  variables: [],
  status: "active",
  updatedAt: Date.now(),
})

describe("native Plate agent operations", () => {
  it("inserts, replaces, removes, and moves by stable top-level IDs", () => {
    const state = session()
    expect(executeTool("insertNodes", { nodes: [node("d", "D")], beforeId: "b" }, state, "[]").success).toBe(true)
    expect(state.content.map((item) => (item as { id: string }).id)).toEqual(["a", "d", "b", "c"])
    expect(executeTool("replaceNode", { nodeId: "b", node: node("b", "B2") }, state, "[]").success).toBe(true)
    expect(executeTool("removeNodes", { nodeIds: ["a"] }, state, "[]").success).toBe(true)
    expect(executeTool("moveNodes", { nodeIds: ["c"], beforeId: "b" }, state, "[]").success).toBe(true)
    expect(state.content.map((item) => (item as { id: string }).id)).toEqual(["d", "c", "b"])
  })

  it("rejects duplicate IDs and malformed replacement nodes", () => {
    const state = session()
    expect(executeTool("insertNodes", { nodes: [node("a", "duplicate")] }, state, "[]").success).toBe(false)
    expect(executeTool("replaceNode", { nodeId: "b", node: { id: "b", type: "p" } }, state, "[]").success).toBe(false)
    expect(state.content.map((item) => (item as { id: string }).id)).toEqual(["a", "b", "c"])
  })

  it("rejects equation nodes without texExpression", () => {
    const state = session()
    const result = executeTool("insertNodes", {
      nodes: [{ id: "eq-1", type: "equation", children: [{ text: "" }] }],
    }, state, "[]")
    expect(result.success).toBe(false)
    expect(result.error).toContain("Equation nodes require a string texExpression")
    expect(state.content.map((item) => (item as { id: string }).id)).toEqual(["a", "b", "c"])
  })

  it("updates title and publishing without touching content", () => {
    const state = session()
    expect(executeTool("setTitle", { title: "New title" }, state, "[]").success).toBe(true)
    expect(executeTool("setPublishing", { publishing: { footer: true } }, state, "[]").success).toBe(true)
    expect(state.title).toBe("New title")
    expect(state.publishing).toEqual({ pageNumbers: true, footer: true })
    expect(state.content[0]).toEqual(node("a", "A"))
  })

  it("enforces authorization at executeTool and leaves denied sessions unchanged", () => {
    const state = session()
    const before = structuredClone(state)
    const result = executeTool("setTitle", { title: "Denied" }, state, "[]", {
      authorization: { allowDocumentMutation: false },
    })
    expect(result.success).toBe(false)
    expect(result.error).toContain("not authorized")
    expect(state).toEqual(before)
  })

  it("rejects recursive ID collisions without partially applying an insert", () => {
    const state = session()
    const original = structuredClone(state.content)
    const nested = { id: "d", type: "callout", children: [{ id: "a", type: "p", children: [{ text: "collision" }] }] }
    const result = executeTool("insertNodes", { nodes: [nested] }, state, "[]")
    expect(result.success).toBe(false)
    expect(result.error).toContain("Duplicate node id")
    expect(state.content).toEqual(original)
  })

  it("round-trips variables and applies trusted templates only to empty documents", () => {
    const state = session()
    expect(executeTool("setVariables", { variables: [{ key: "company", value: "Acme" }] }, state, "[]").success).toBe(true)
    expect(state.variables).toEqual([{ key: "company", value: "Acme" }])
    expect(executeTool("selectTemplate", { templateId: "academic-report" }, state, "[]").success).toBe(false)

    const empty = { ...session(), content: [] }
    const result = executeTool("selectTemplate", { templateId: "academic-report" }, empty, "[]")
    expect(result.success).toBe(true)
    expect(empty.content.length).toBeGreaterThan(0)
    expect(new Set(empty.content.map((item) => item.id)).size).toBe(empty.content.length)

    const defaultEmptyDoc = { ...session(), content: [node("p1", "")] }
    const defaultResult = executeTool("selectTemplate", { templateId: "academic-report" }, defaultEmptyDoc, "[]")
    expect(defaultResult.success).toBe(true)
    expect(defaultEmptyDoc.content.length).toBeGreaterThan(0)
  })

  it("rejects an individually oversized readDocument node instead of silently omitting it", () => {
    const state = { ...session(), content: [node("huge", "x".repeat(80_000)), node("small", "ok")] }
    const result = executeTool("readDocument", { limit: 20 }, state, "[]")
    expect(result.success).toBe(false)
    expect(result.error).toContain("huge")
    expect(result.error).toContain("response limit")
  })

  it("normalizes media string captions to Plate text node arrays in insertNodes and replaceNode", () => {
    const state = session()
    const insertResult = executeTool("insertNodes", {
      nodes: [{ id: "img-tool", type: "img", url: "https://example.com/tool.png", caption: "Agent Caption", children: [{ text: "" }] }],
    }, state, "[]")
    expect(insertResult.success).toBe(true)
    expect(state.content[3]).toMatchObject({
      id: "img-tool",
      type: "img",
      caption: [{ text: "Agent Caption" }],
    })

    const replaceResult = executeTool("replaceNode", {
      nodeId: "img-tool",
      node: { id: "img-tool", type: "img", url: "https://example.com/tool.png", caption: "Replaced Caption", children: [{ text: "" }] },
    }, state, "[]")
    expect(replaceResult.success).toBe(true)
    expect(state.content[3]).toMatchObject({
      id: "img-tool",
      type: "img",
      caption: [{ text: "Replaced Caption" }],
    })
  })

  it("rejects duplicate mutation IDs and invalid showChanges baselines", async () => {
    const state = session()
    expect(executeTool("removeNodes", { nodeIds: ["a", "a"] }, state, "[]").success).toBe(false)
    expect(executeTool("moveNodes", { nodeIds: ["a", "a"], afterId: "c" }, state, "[]").success).toBe(false)
    const malformedBaseline = executeTool("showChanges", {}, state, "not-json")
    expect(malformedBaseline.success).toBe(false)
    expect(malformedBaseline.error).toContain("not valid JSON")
  })

  it("reports every affected ID when showChanges contains a pure reorder", () => {
    const state = session()
    state.content = [state.content[2], state.content[0], state.content[1]]

    const result = executeTool("showChanges", {}, state, JSON.stringify(session().content))

    expect(result.success).toBe(true)
    expect(result.operation).toMatchObject({
      changedNodeIds: ["c", "a", "b"],
    })
  })
})

describe("tool envelope audit regressions", () => {
  it("rejects duplicate call identities and nonobject arguments", async () => {
    const { validateToolBatch } = await import("./tools")
    expect(validateToolBatch([{ id: "same", name: "readDocument", args: {} }, { id: "same", name: "readDocument", args: {} }]).valid).toBe(false)
    expect(validateToolBatch([{ id: "call", name: "compileDocument", args: "bad json" }]).valid).toBe(false)
    expect(validateToolBatch([{ id: { bad: true }, name: "readDocument", args: {} }]).valid).toBe(false)
    expect(validateToolBatch(Array.from({ length: 33 }, (_, index) => ({ id: `call-${index}`, name: "readDocument", args: {} }))).valid).toBe(false)
  })
})
