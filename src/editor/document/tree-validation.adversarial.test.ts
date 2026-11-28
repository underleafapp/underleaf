import { describe, expect, it } from "vitest"

import { findTreeBoundsIssue } from "./tree-validation"

describe("tree bounds validation", () => {
  it("reports the offending path without recursively walking the tree", () => {
    const content = [{ type: "p", children: [{ text: "a" }, { text: "b" }] }]
    expect(findTreeBoundsIssue(content, { maxNodes: 2 })).toEqual({
      message: "Content exceeds the maximum of 2 nodes",
      path: [0, "children", 1],
    })
  })

  it("rejects a depth boundary before a hostile deep tree reaches Zod", () => {
    let node: unknown = { type: "p", children: [{ text: "leaf" }] }
    for (let index = 0; index < 4; index++) node = { type: "blockquote", children: [node] }
    expect(findTreeBoundsIssue([node], { maxDepth: 2 })).toEqual({
      message: "Content exceeds the maximum nesting depth of 2",
      path: [0, "children", 0, "children", 0, "children", 0],
    })
  })

  it("leaves non-array input for the composed Zod shape", () => {
    expect(findTreeBoundsIssue({ children: [] })).toBeNull()
  })
})

