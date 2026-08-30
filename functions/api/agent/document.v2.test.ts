import { describe, expect, it } from "vitest"
import { computeAgentDocumentDigest, validateAgentContent, validateAgentState } from "./document"

const node = (id: string, text: string) => ({ id, type: "p", children: [{ text }] })

describe("V2 agent document contract", () => {
  it("rejects nested duplicate IDs and oversized nodes", () => {
    expect(validateAgentContent([node("a", "A"), { id: "b", type: "callout", children: [{ id: "a", type: "p", children: [{ text: "duplicate" }] }] }]).success).toBe(false)
    expect(validateAgentContent([{ id: "large", type: "p", children: [{ text: "x".repeat(256_001) }] }]).success).toBe(false)
  })

  it("rejects duplicate variable keys and produces a stable digest", () => {
    const state = { content: [node("a", "A")], title: "Doc", publishing: {}, variables: [{ key: "x", value: "1" }] }
    expect(validateAgentState({ ...state, variables: [{ key: "x", value: "1" }, { key: "x", value: "2" }] }).success).toBe(false)
    expect(computeAgentDocumentDigest(state)).toBe(computeAgentDocumentDigest(structuredClone(state)))
  })
})
