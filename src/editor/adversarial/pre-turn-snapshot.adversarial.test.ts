import { describe, it, expect } from "vitest"
import { createDocumentDiff } from "../document/diff"
import type { DocumentSnapshotData } from "../document/apply-agent-snapshot"

function makeDocData(overrides: Partial<DocumentSnapshotData> = {}): DocumentSnapshotData {
  return {
    title: "Quantum Computing Overview",
    content: [
      { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
      { id: "p1", type: "p", children: [{ text: "Qubits exhibit superposition and entanglement." }] },
      { id: "eq1", type: "equation", texExpression: "|\\psi\\rangle = \\alpha|0\\rangle + \\beta|1\\rangle", children: [{ text: "" }] },
    ],
    publishing: { fontFamily: "inter" },
    variables: [{ key: "author", value: "Dr. Smith" }],
    ...overrides,
  }
}

describe("Pre-Turn Snapshot & Diff Adversarial Tests", () => {
  it("calculates exact granular diff between pre-turn baseline and AI mutated document", () => {
    const baseline = makeDocData()

    // Agent executes edits: modifies p1, adds p2, removes eq1, modifies title and publishing
    const mutated = makeDocData({
      title: "Quantum Information Theory",
      publishing: { fontFamily: "libertine", documentType: "report" },
      content: [
        { id: "h1", type: "h1", children: [{ text: "Introduction" }] },
        { id: "p1", type: "p", children: [{ text: "Qubits exhibit quantum entanglement and decoherence." }] },
        { id: "p2", type: "p", children: [{ text: "A new section added by the AI." }] },
      ],
    })

    const diff = createDocumentDiff(mutated, baseline)

    expect(diff.valid).toBe(true)
    expect(diff.hasChanges).toBe(true)
    expect(diff.summary.added).toBe(1) // p2
    expect(diff.summary.removed).toBe(1) // eq1
    expect(diff.summary.modified).toBe(1) // p1

    // Metadata diffs
    const titleChange = diff.metadataChanges.find((m) => m.field === "title")
    expect(titleChange).toBeDefined()
    expect(titleChange?.oldValue).toBe("Quantum Computing Overview")
    expect(titleChange?.newValue).toBe("Quantum Information Theory")

    const publishingChange = diff.metadataChanges.find((m) => m.field === "publishing")
    expect(publishingChange).toBeDefined()

    // Undo scenario: Reverting back to baseline yields no diff
    const undoneDiff = createDocumentDiff(baseline, baseline)
    expect(undoneDiff.valid).toBe(true)
    expect(undoneDiff.hasChanges).toBe(false)
    expect(undoneDiff.summary.added).toBe(0)
    expect(undoneDiff.summary.removed).toBe(0)
    expect(undoneDiff.summary.modified).toBe(0)
  })
})
