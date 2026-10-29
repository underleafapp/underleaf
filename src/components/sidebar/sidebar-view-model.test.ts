import { describe, expect, it } from "vitest"
import { createSidebarViewModel, type SidebarViewModelInput } from "./sidebar-view-model"

function createInput(overrides: Partial<SidebarViewModelInput> = {}): SidebarViewModelInput {
  return {
    contentOnly: false,
    searchQuery: "",
    matchingDrafts: [],
    matchingGuides: [],
    pinnedDrafts: [],
    recentDrafts: [],
    pinnedIdSet: new Set(),
    currentDraftId: null,
    ...overrides,
  }
}

describe("createSidebarViewModel", () => {
  it("derives query state at the shell boundary", () => {
    expect(createSidebarViewModel(createInput({ searchQuery: "  proposal " })).hasQuery).toBe(true)
    expect(createSidebarViewModel(createInput({ searchQuery: "  " })).hasQuery).toBe(false)
  })

  it("keeps selected collections and identity state together", () => {
    const pinnedIdSet = new Set(["draft-1"])
    const matchingDrafts = [{ id: "draft-1", title: "Planning", updatedAt: 1, nodeCount: 2 }]
    const matchingGuides = [{ slug: "start", title: "Getting started", description: "Basics" }]

    const viewModel = createSidebarViewModel(createInput({
      searchQuery: "plan",
      matchingDrafts,
      matchingGuides,
      pinnedIdSet,
      currentDraftId: "draft-1",
    }))

    expect(viewModel.matchingDrafts).toBe(matchingDrafts)
    expect(viewModel.matchingGuides).toBe(matchingGuides)
    expect(viewModel.pinnedIdSet).toBe(pinnedIdSet)
    expect(viewModel.currentDraftId).toBe("draft-1")
  })

  it("exposes a compact render boundary", () => {
    const model = createSidebarViewModel(createInput())
    expect(model).toEqual(expect.objectContaining({ contentOnly: false, hasQuery: false }))
  })
})
