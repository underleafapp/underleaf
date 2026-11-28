import { describe, expect, it } from "vitest"
import { computeDocumentDigest } from "./document-digest"

describe("document digest", () => {
  it("changes when canonical Plate content or metadata changes", () => {
    const base = { content: [{ id: "n1", type: "p", children: [{ text: "A" }] }], title: "Doc", publishing: {}, variables: [] }
    expect(computeDocumentDigest(base)).toBe(computeDocumentDigest(structuredClone(base)))
    expect(computeDocumentDigest({ ...base, title: "Changed" })).not.toBe(computeDocumentDigest(base))
    expect(computeDocumentDigest({ ...base, content: [{ id: "n1", type: "p", children: [{ text: "B" }] }] })).not.toBe(computeDocumentDigest(base))
  })
})
