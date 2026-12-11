import { describe, expect, it } from "vitest"
import { createProposalState, proposalIsPending, proposalReducer } from "./proposal-state"
import { structuredProposal, textProposal } from "./proposal-adapters"

describe("inline AI proposal state", () => {
  it("moves from idle to an explicit proposal and clears on reject", () => {
    let state = createProposalState<{ original: string; proposed: string }>()
    state = proposalReducer(state, { type: "propose", proposal: { original: "a", proposed: "b" } })
    expect(proposalIsPending(state)).toBe(true)
    state = proposalReducer(state, { type: "clear" })
    expect(state).toEqual(createProposalState())
  })

  it("keeps context-specific no-op and structured validation pure", () => {
    expect(textProposal("same", "same")).toBeNull()
    expect(structuredProposal("before", { value: "same" }, { value: "same" }, JSON.stringify)).toBeNull()
    expect(structuredProposal("before", { value: "same" }, { value: "new" }, JSON.stringify)).toMatchObject({ data: { value: "new" } })
  })
})
