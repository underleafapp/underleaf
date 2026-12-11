import { describe, expect, it } from "vitest"

import {
  arePersistedDocumentFieldsEqual,
  computePersistedDocumentDigest,
  projectPersistedDocument,
} from "./persistence-semantics"

const base = {
  id: "doc-1",
  title: "Draft",
  content: [{ id: "p-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: { margin: "normal", transient: undefined },
  variables: [{ key: "name", value: "Ada" }],
}

describe("persisted document semantics", () => {
  it("projects only canonical fields and omits transient identity by default", () => {
    expect(projectPersistedDocument({ ...base, createdAt: "old", updatedAt: "new" } as typeof base & Record<string, unknown>)).toEqual({
      title: "Draft",
      content: base.content,
      publishing: { margin: "normal" },
      variables: base.variables,
    })
  })

  it("ignores timestamps and key order while detecting persisted changes", () => {
    const changedOrder = {
      ...base,
      publishing: { transient: undefined, margin: "normal" },
      createdAt: "new",
      updatedAt: "later",
    }
    expect(arePersistedDocumentFieldsEqual(base, changedOrder)).toBe(true)
    expect(computePersistedDocumentDigest(base)).toBe(computePersistedDocumentDigest(changedOrder))
    expect(computePersistedDocumentDigest({ ...base, title: "Changed" })).not.toBe(computePersistedDocumentDigest(base))
  })

  it("retains empty-paragraph equivalence without hiding real content edits", () => {
    const empty = { ...base, content: [{ id: "p-1", type: "p", children: [{ text: "" }] }] }
    const normalized = { ...base, content: [{ id: "p-1", type: "p", children: [{ text: "", bold: false }] }] }
    expect(arePersistedDocumentFieldsEqual(empty, normalized)).toBe(true)
    expect(arePersistedDocumentFieldsEqual(base, { ...base, content: [{ id: "p-1", type: "p", children: [{ text: "Changed" }] }] })).toBe(false)
  })
})

