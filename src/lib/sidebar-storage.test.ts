import { beforeEach, describe, expect, it } from "vitest"
import { useAuthStore } from "@/lib/auth-store"
import { getExpandedFolderIds, getPinnedDraftIds, getSectionState, getTrashedDrafts } from "./sidebar-storage"

beforeEach(() => {
  localStorage.clear()
  useAuthStore.setState({
    user: { id: "account-a", email: "a@example.com", name: null, avatar_url: null, plan: "free" },
    effectiveUserId: "account-a",
  })
})

describe("account-scoped sidebar storage", () => {
  it("does not show a previous browser user's unscoped pins, trash, or expansion state", () => {
    localStorage.setItem("underleaf:sidebar-favorites", JSON.stringify(["private-draft"]))
    localStorage.setItem("underleaf:sidebar-trash", JSON.stringify([{ id: "private-draft" }]))
    localStorage.setItem("underleaf:sidebar-sections", JSON.stringify({ folders: false }))
    localStorage.setItem("underleaf:sidebar-expanded-folders", JSON.stringify(["private-folder"]))

    expect(getPinnedDraftIds()).toEqual([])
    expect(getTrashedDrafts()).toEqual([])
    expect(getSectionState("folders", true)).toBe(true)
    expect(getExpandedFolderIds()).toEqual([])
  })

  it("keeps unscoped legacy state available to anonymous sessions", () => {
    useAuthStore.setState({ user: null, effectiveUserId: "anonymous-a" })
    localStorage.setItem("underleaf:sidebar-favorites", JSON.stringify(["legacy-draft"]))

    expect(getPinnedDraftIds()).toEqual(["legacy-draft"])
  })
})
