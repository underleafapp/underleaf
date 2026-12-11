import { describe, expect, it } from "vitest"

import {
  applyDocumentCommand,
  applyContentCommand,
} from "./commands"
import { isDocumentElement } from "./node-identity"
import { collectNodeIds } from "./node-utils"
import type { DocumentContent } from "./schema"

const content = [
  { id: "a", type: "p", children: [{ text: "A" }] },
  { id: "b", type: "p", children: [{ text: "B" }] },
  { id: "c", type: "p", children: [{ text: "C" }] },
] as DocumentContent

const generated = (() => {
  let index = 0
  return () => `generated-${++index}`
})()

describe("typed document commands", () => {
  it("inserts nodes with repaired IDs at a stable anchor", () => {
    const result = applyContentCommand(content, {
      type: "insertNodes",
      nodes: [
        { id: "b", type: "p", children: [{ text: "duplicate" }] },
        { type: "p", children: [{ text: "new" }] },
      ],
      afterId: "a",
    }, { createId: generated })

    expect(result.map((node) => node.id)).toEqual(["a", "generated-1", "generated-2", "b", "c"])
    expect(new Set(result.map((node) => node.id)).size).toBe(result.length)
  })

  it("replaces by stable ID and rejects a conflicting explicit identity", () => {
    const result = applyContentCommand(content, {
      type: "replaceNode",
      nodeId: "b",
      node: { type: "blockquote", children: [{ text: "Replacement" }] },
    }, { createId: generated })
    expect(result[1]).toMatchObject({ id: "b", type: "blockquote" })
    expect(() => applyContentCommand(content, {
      type: "replaceNode",
      nodeId: "b",
      node: { id: "other", type: "p", children: [{ text: "bad" }] },
    })).toThrowError("Replacement node must retain nodeId")
  })

  it("moves and wraps top-level nodes while retaining selection semantics", () => {
    const moved = applyDocumentCommand({ content, selection: { nodeIds: ["b", "c"] } }, {
      type: "moveNodes",
      nodeIds: ["b", "c"],
      beforeId: "a",
    })
    expect(moved.content.map((node) => node.id)).toEqual(["b", "c", "a"])
    expect(moved.selection).toEqual({ nodeIds: ["b", "c"] })

    const wrapped = applyDocumentCommand({ content, selection: null }, {
      type: "wrapNodes",
      nodeIds: ["a", "b"],
      wrapper: { type: "blockquote" },
      select: true,
    }, { createId: generated })
    expect(wrapped.content).toHaveLength(2)
    expect(wrapped.content[0]).toMatchObject({ type: "blockquote", children: content.slice(0, 2) })
    expect(wrapped.selection?.nodeIds).toHaveLength(1)
    expect(wrapped.selection?.nodeIds[0]).not.toBe("a")
  })

  it("creates canonical table rows, cells, and paragraphs with unique IDs", () => {
    const result = applyContentCommand(content, {
      type: "insertTable",
      rows: 2,
      columns: 3,
      header: true,
      select: true,
    }, { createId: generated })
    const table = result[3]
    const ids = [...collectNodeIds(table)]
    expect(table).toMatchObject({ type: "table" })
    expect(table.children).toHaveLength(2)
    const firstRow = element(table.children[0])
    const secondRow = element(table.children[1])
    expect(element(firstRow.children[0]).type).toBe("th")
    expect(element(secondRow.children[0]).type).toBe("td")
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("normalizes selection to document order and supports clearing", () => {
    const selected = applyDocumentCommand({ content, selection: null }, { type: "selectNodes", nodeIds: ["c", "a"] })
    expect(selected.selection).toEqual({ nodeIds: ["a", "c"] })
    expect(applyDocumentCommand(selected, { type: "clearSelection" }).selection).toBeNull()
  })

  it("rejects removing every node without mutating the input state", () => {
    const state = { content, selection: { nodeIds: ["a"] } }
    const before = structuredClone(state)

    expect(() => applyDocumentCommand(state, {
      type: "removeNodes",
      nodeIds: ["a", "b", "c"],
    })).toThrowError("Document command cannot produce empty content")
    expect(state).toEqual(before)
  })

  it("rejects an invalid move atomically and preserves the original content reference", () => {
    const state = { content, selection: null }

    expect(() => applyDocumentCommand(state, {
      type: "moveNodes",
      nodeIds: ["a"],
      beforeId: "missing",
    })).toThrowError("Move target node was not found")
    expect(state.content).toBe(content)
    expect(state.content.map((node) => node.id)).toEqual(["a", "b", "c"])
  })

  it("rejects ambiguous anchors and empty insertions", () => {
    expect(() => applyContentCommand(content, {
      type: "insertNodes",
      nodes: [{ type: "p", children: [{ text: "new" }] }],
      beforeId: "a",
      afterId: "b",
    })).toThrowError("Provide beforeId or afterId, not both")
    expect(() => applyContentCommand(content, { type: "insertNodes", nodes: [] }))
      .toThrowError("insertNodes requires a non-empty nodes array")
  })

  it("rejects duplicate selection identities before changing state", () => {
    expect(() => applyDocumentCommand({ content, selection: null }, {
      type: "selectNodes",
      nodeIds: ["a", "a"],
    })).toThrowError("selectNodes contains duplicate node IDs")
  })

  it("reconciles selection after removal", () => {
    const result = applyDocumentCommand({ content, selection: { nodeIds: ["a", "b"] } }, {
      type: "removeNodes",
      nodeIds: ["b"],
    })
    expect(result.selection).toEqual({ nodeIds: ["a"] })
  })

  it("moves requested nodes in document order", () => {
    const result = applyContentCommand(content, {
      type: "moveNodes",
      nodeIds: ["c", "a"],
      afterId: "b",
    })
    expect(result.map((node) => node.id)).toEqual(["b", "a", "c"])
  })

  it("wraps non-contiguous nodes at the first selected position", () => {
    const result = applyContentCommand(content, {
      type: "wrap",
      nodeIds: ["a", "c"],
      wrapper: { type: "blockquote" },
    }, { createId: generated })
    expect(result.map((node) => node.type)).toEqual(["blockquote", "p"])
    expect(result[0].children).toMatchObject([{ id: "a" }, { id: "c" }])
  })
})

function element(value: unknown): { type: unknown; children: unknown[] } {
  if (!isDocumentElement(value)) throw new Error("Expected a document element")
  return value
}
