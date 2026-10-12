import { describe, expect, it } from "vitest"
import { computeAgentDocumentDigest } from "./document-digest"

describe("agent document digest compatibility", () => {
  it("matches the persisted browser digest vector for the same native state", () => {
    const document = (text: string) => ({
      title: "audit",
      content: [{ id: "p", type: "p", children: [{ text }] }],
      publishing: {},
      variables: [],
    })
    expect(computeAgentDocumentDigest(document("17iql9e/91991"))).toBe("58246104")
    expect(computeAgentDocumentDigest(document("1dv3oez/93698"))).toBe("58246104")
  })

  it("normalizes object key order, undefined publishing fields, and absent variables", () => {
    const first = {
      title: "Draft",
      content: [{ id: "p-1", type: "p", children: [{ text: "Hello" }] }],
      publishing: { margin: "normal", transient: undefined },
    }
    const reordered = {
      content: [{ children: [{ text: "Hello" }], type: "p", id: "p-1" }],
      publishing: { transient: undefined, margin: "normal" },
      title: "Draft",
      variables: [],
    }
    expect(computeAgentDocumentDigest(first)).toBe(computeAgentDocumentDigest(reordered))
  })

  it("excludes document identity and volatile timestamps from the digest", () => {
    const base = {
      title: "Draft",
      content: [{ id: "p-1", type: "p", children: [{ text: "Hello" }] }],
      publishing: {},
      variables: [],
    }
    expect(computeAgentDocumentDigest({ ...base, id: "doc-a", updatedAt: "earlier" })).toBe(computeAgentDocumentDigest({ ...base, id: "doc-b", updatedAt: "later" }))
  })

  it("rejects cyclic and non-finite state rather than producing a misleading wire digest", () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    expect(() => computeAgentDocumentDigest({ title: "Draft", content: [cycle] })).toThrow("cyclic state")
    expect(() => computeAgentDocumentDigest({ title: "Draft", content: [{ value: Number.NaN }] })).toThrow("finite numbers")
  })
})
