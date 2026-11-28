import { describe, expect, it } from "vitest"

import { findDuplicateNodeIds } from "./identity-validation"

describe("identity validation", () => {
  it("finds duplicate IDs across nested descendants in document order", () => {
    const content = [
      { id: "root", type: "p", children: [{ id: "shared", type: "a", children: [{ text: "one" }] }] },
      { id: "other", type: "p", children: [{ id: "shared", type: "a", children: [{ text: "two" }] }] },
    ]
    expect(findDuplicateNodeIds(content)).toEqual([
      { id: "shared", path: [1, "children", 0, "id"] },
    ])
  })

  it("does not treat missing IDs or leaf text as identities", () => {
    expect(findDuplicateNodeIds([
      { type: "p", children: [{ text: "a" }, { text: "b" }] },
      { type: "p", children: [{ text: "c" }] },
    ])).toEqual([])
  })
})

