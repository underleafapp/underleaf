import { beforeEach, describe, expect, it } from "vitest"
import { useAuthStore } from "@/lib/auth-store"
import { getPinnedDraftIds, getSectionState, getSidebarVisibility, getTrashedDrafts, setSidebarVisibility } from "./sidebar-storage"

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
    localStorage.setItem("underleaf:sidebar-sections", JSON.stringify({ favorites: false }))

    expect(getPinnedDraftIds()).toEqual([])
    expect(getTrashedDrafts()).toEqual([])
    expect(getSectionState("favorites", true)).toBe(true)
  })

  it("normalizes and filters persisted trash metadata through the DraftMeta contract", () => {
    localStorage.setItem("underleaf:sidebar-trash:v2:account:account-a", JSON.stringify([
      { id: "draft-1", title: "Notes", updatedAt: "2026-09-01T00:00:00.000Z", nodeCount: 2, deletedAt: 10 },
      { id: "", title: "Invalid", updatedAt: 0, nodeCount: 1, deletedAt: 11 },
    ]))

    expect(getTrashedDrafts()).toEqual([{
      id: "draft-1",
      title: "Notes",
      updatedAt: Date.parse("2026-09-01T00:00:00.000Z"),
      nodeCount: 2,
      deletedAt: 10,
    }])
  })

  it("keeps unscoped legacy state available to anonymous sessions", () => {
    useAuthStore.setState({ user: null, effectiveUserId: "anonymous-a" })
    localStorage.setItem("underleaf:sidebar-favorites", JSON.stringify(["legacy-draft"]))

    expect(getPinnedDraftIds()).toEqual(["legacy-draft"])
  })

  it("scopes sidebar visibility and migrates the legacy boolean for anonymous sessions", () => {
    useAuthStore.setState({ user: null, effectiveUserId: "anonymous-a" })
    localStorage.setItem("underleaf:show-home-sidebar", "false")

    expect(getSidebarVisibility()).toBe(false)
    setSidebarVisibility(true)
    expect(getSidebarVisibility()).toBe(true)
    expect(localStorage.getItem("underleaf:show-home-sidebar:v2:anonymous:anonymous-a")).toBe("true")
  })
})

describe("workspace width storage", () => {
  it("defaults to 512px when unset", async () => {
    const { getWorkspaceWidth } = await import("./sidebar-storage")
    expect(getWorkspaceWidth()).toBe(512)
  })

  it("stores and retrieves a valid workspace width", async () => {
    const { getWorkspaceWidth, setWorkspaceWidth } = await import("./sidebar-storage")
    setWorkspaceWidth(640)
    expect(getWorkspaceWidth()).toBe(640)
  })

  it("clamps workspace width to minimum and maximum bounds", async () => {
    const { getWorkspaceWidth, setWorkspaceWidth, MIN_WORKSPACE_WIDTH, MAX_WORKSPACE_WIDTH } = await import("./sidebar-storage")
    setWorkspaceWidth(100)
    expect(getWorkspaceWidth()).toBe(MIN_WORKSPACE_WIDTH)

    setWorkspaceWidth(2500)
    expect(getWorkspaceWidth()).toBe(MAX_WORKSPACE_WIDTH)
  })
})
