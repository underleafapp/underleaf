import { describe, expect, it } from "vitest"

import {
  collectDocumentNodeIds,
  createDocumentNodeId,
  ensureDocumentNodeIds,
  isDocumentElement,
} from "./node-identity"

describe("document node identity boundary", () => {
  it("repairs duplicates at every nesting level without changing leaves", () => {
    const value = [{
      id: "root",
      type: "table",
      children: [{
        id: "root",
        type: "tr",
        children: [{ id: "cell", type: "td", children: [{ text: "keep" }] }],
      }],
    }]
    const normalized = ensureDocumentNodeIds(value, { createId: () => "fresh" })
    const root = element(Array.isArray(normalized) ? normalized[0] : undefined)
    const row = element(root.children[0])
    const cell = element(row.children[0])
    expect(root.id).toBe("root")
    expect(row.id).toBe("fresh")
    expect(cell.id).toBe("cell")
    expect(cell.children[0]).toEqual({ text: "keep" })
    expect(collectDocumentNodeIds(normalized).size).toBe(3)
  })

  it("allocates a deterministic suffix when a factory repeatedly collides", () => {
    expect(createDocumentNodeId(new Set(["node", "node-1"]), () => "node")).toBe("node-2")
  })

  it("repairs deeply nested input without using the JavaScript call stack", () => {
    let value: unknown = { type: "p", children: [{ text: "leaf" }] }
    for (let depth = 0; depth < 10_000; depth++) {
      value = { type: "toggle", children: [value] }
    }

    let generated = 0
    const normalized = ensureDocumentNodeIds(value, { createId: () => `deep-${++generated}` })
    expect(isDocumentElement(normalized)).toBe(true)
    expect(collectDocumentNodeIds(normalized).size).toBe(10_001)
  })
})

function element(value: unknown): { id?: unknown; children: unknown[] } {
  if (!isDocumentElement(value)) throw new Error("Expected a document element")
  return value
}
