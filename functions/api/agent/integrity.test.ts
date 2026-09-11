import { describe, expect, it } from "vitest"
import { hasExplicitNoChangeOutcome, isLikelyMutationRequest, summarizeDocumentDiff } from "./integrity"
import type { AgentDocumentState } from "./document"

const base: AgentDocumentState = {
  title: "Document",
  content: [{ id: "p-1", type: "p", children: [{ text: "Hello" }] }],
  publishing: {},
  variables: [],
}

describe("agent document integrity", () => {
  it("summarizes actual node and metadata changes, not model claims", () => {
    const diff = summarizeDocumentDiff(base, {
      ...base,
      title: "Updated",
      content: [
        { id: "p-1", type: "p", children: [{ text: "Hello world" }] },
        { id: "p-2", type: "p", children: [{ text: "New section" }] },
      ],
    })

    expect(diff.changed).toBe(true)
    expect(diff.changedNodeIds).toEqual(["p-1", "p-2"])
    expect(diff.summary).toContain("updated 1 node (p-1)")
    expect(diff.summary).toContain("inserted 1 node (p-2)")
    expect(diff.summary).toContain("updated the document title")
  })

  it("treats key ordering differences as unchanged", () => {
    const reorderedKeys = {
      ...base,
      content: [{ children: [{ text: "Hello" }], type: "p", id: "p-1" }],
    }
    const diff = summarizeDocumentDiff(base, reorderedKeys)
    expect(diff.changed).toBe(false)
    expect(diff.summary).toBe("No document changes were applied.")
  })

  it("requires an explicit no-change explanation for mutation requests", () => {
    expect(isLikelyMutationRequest("Add the missing code block")).toBe(true)
    expect(isLikelyMutationRequest("Can you replace the introduction?")).toBe(true)
    expect(isLikelyMutationRequest("Fix the grammar and format the headings")).toBe(true)
    expect(isLikelyMutationRequest("What is the document title?")).toBe(false)
    expect(isLikelyMutationRequest("What changed?")).toBe(false)
    expect(isLikelyMutationRequest("What changes should I make?")).toBe(false)
    expect(isLikelyMutationRequest("Can you tell me what to change?")).toBe(false)
    expect(isLikelyMutationRequest("Please do not change the document")).toBe(false)
    expect(hasExplicitNoChangeOutcome({ validation: "No changes were needed", message: "Already correct" })).toBe(true)
    expect(hasExplicitNoChangeOutcome({ validation: "valid", message: "Done" })).toBe(false)
  })
})
