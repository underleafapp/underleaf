import { describe, expect, it } from "vitest"

import {
  collectNodeIds,
  documentNodeText,
  firstNodeString,
  isNodeRecord,
  nodeChildren,
  nodeId,
  nodeType,
  uniqueNodeId,
  freshenFragmentIds,
} from "./node-utils"

describe("document node utilities", () => {
  it("freshens incoming text-leaf IDs without rewriting opaque metadata", () => {
    const value = [{ id: 'root', type: 'p', metadata: { id: 'keep' }, children: [{ id: 'existing', text: 'incoming' }] }]
    const next = freshenFragmentIds(value, ['existing', 'root'])
    expect(next[0].children[0].id).not.toBe('existing')
    expect(next[0].id).not.toBe('root')
    expect(next[0].metadata.id).toBe('keep')
    expect(value[0].children[0].id).toBe('existing')
  })
  const tree = [{
    id: " root ",
    type: "p",
    children: [
      { text: "Hello " },
      { id: "link", type: "a", children: [{ text: "world" }] },
      null,
    ],
  }]

  it("reads node structure through one defensive boundary", () => {
    expect(isNodeRecord(tree[0])).toBe(true)
    expect(isNodeRecord([])).toBe(false)
    expect(nodeChildren(tree[0])).toHaveLength(3)
    expect(nodeChildren(null)).toEqual([])
    expect(nodeType(tree[0])).toBe("p")
    expect(nodeType(null, "fallback")).toBe("fallback")
    expect(nodeId(tree[0])).toBe("root")
    expect(firstNodeString({ url: 4, preview: "image.png" }, ["url", "preview"])).toBe("image.png")
  })

  it("walks text and identities without recursion", () => {
    expect(documentNodeText(tree)).toBe("Hello world")
    expect(collectNodeIds(tree)).toEqual(new Set(["root", "link"]))

    let nested: unknown = { text: "deep" }
    for (let index = 0; index < 10_000; index += 1) nested = { children: [nested] }
    expect(documentNodeText(nested)).toBe("deep")
  })

  it("allocates deterministic collision-free identities", () => {
    expect(uniqueNodeId(new Set(), () => " fresh ")).toBe("fresh")
    expect(uniqueNodeId(new Set(["node", "node-1"]), () => "")).toBe("node-2")
  })
})
