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

  it("updates title and publishing without touching content", () => {
    const state = session()
    expect(executeTool("setTitle", { title: "New title" }, state, "[]").success).toBe(true)
    expect(executeTool("setPublishing", { publishing: { footer: true } }, state, "[]").success).toBe(true)
    expect(state.title).toBe("New title")
    expect(state.publishing).toEqual({ pageNumbers: true, footer: true })
    expect(state.content[0]).toEqual(node("a", "A"))
  })
})
