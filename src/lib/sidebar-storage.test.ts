import { beforeEach, describe, expect, it, vi } from "vitest"
import { useAuthStore } from "@/lib/auth-store"
import {
  createSidebarStorageRepository,
  emptyTrash,
  getLeftWorkspaceWidth,
  getPinnedDraftIds,
  getSectionState,
  getSidebarVisibility,
  getSidebarWidth,
  getTrashedDrafts,
  moveToTrash,
  restoreFromTrash,
  setDraftPinned,
  setLeftWorkspaceWidth,
  setSidebarVisibility,
  toggleDraftPinned,
} from "./sidebar-storage"

beforeEach(() => {
  localStorage.clear()
  useAuthStore.setState({
    user: { id: "account-a", email: "a@example.com", name: null, avatar_url: null, plan: "free" },
    effectiveUserId: "account-a",
  })
})

describe("account-scoped sidebar storage", () => {
  it("keeps account and anonymous repositories in separate versioned scopes", () => {
    const account = createSidebarStorageRepository({ kind: "account", id: "account-a" })
    const anonymous = createSidebarStorageRepository({ kind: "anonymous", id: "anonymous-a" })

    account.write("pinnedDraftIds", ["account-draft"])
    anonymous.write("pinnedDraftIds", ["anonymous-draft"])

    expect(account.read("pinnedDraftIds", [])).toEqual(["account-draft"])
    expect(anonymous.read("pinnedDraftIds", [])).toEqual(["anonymous-draft"])
    expect(localStorage.getItem("underleaf:sidebar-favorites:v2:account:account-a")).toBe(JSON.stringify(["account-draft"]))
    expect(localStorage.getItem("underleaf:sidebar-favorites:v2:anonymous:anonymous-a")).toBe(JSON.stringify(["anonymous-draft"]))
  })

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

  it("rejects malformed scoped payloads instead of returning unchecked values", () => {
    localStorage.setItem("underleaf:sidebar-favorites:v2:account:account-a", JSON.stringify({ ids: ["wrong-shape"] }))
    localStorage.setItem("underleaf:sidebar-trash:v2:account:account-a", JSON.stringify([{ id: "draft", deletedAt: "not-a-time" }]))
    localStorage.setItem("underleaf:sidebar-sections:v2:account:account-a", JSON.stringify({ favorites: "open" }))
    localStorage.setItem("underleaf:sidebar-width:v2:account:account-a", JSON.stringify("not-a-width"))

    expect(getPinnedDraftIds()).toEqual([])
    expect(getTrashedDrafts()).toEqual([])
    expect(getSectionState("favorites", true)).toBe(true)
    expect(getSidebarWidth()).toBe(260)
  })

  it("updates pins and trash through the shared collection pipeline", () => {
    setDraftPinned("draft-1", true)
    setDraftPinned("draft-1", true)
    expect(getPinnedDraftIds()).toEqual(["draft-1"])
    expect(toggleDraftPinned("draft-1")).toBe(false)
    expect(toggleDraftPinned("draft-2")).toBe(true)

    moveToTrash({ id: "draft-2", title: "Notes", updatedAt: 10, nodeCount: 2 })
    expect(getPinnedDraftIds()).toEqual([])
    expect(getTrashedDrafts()).toEqual([expect.objectContaining({ id: "draft-2", title: "Notes" })])
    expect(restoreFromTrash("draft-2")).toEqual(expect.objectContaining({ id: "draft-2" }))
    expect(restoreFromTrash("missing")).toBeNull()

    moveToTrash({ id: "draft-3", title: "", updatedAt: 20, nodeCount: 1 })
    expect(emptyTrash()).toEqual(["draft-3"])
    expect(getTrashedDrafts()).toEqual([])
  })

  it("migrates all available anonymous legacy values once and ignores later unscoped writes", () => {
    useAuthStore.setState({ user: null, effectiveUserId: "anonymous-a" })
    localStorage.setItem("underleaf:sidebar-favorites", JSON.stringify(["before-marker"]))
    localStorage.setItem("underleaf:sidebar-width", "380")

    expect(getPinnedDraftIds()).toEqual(["before-marker"])
    expect(localStorage.getItem("underleaf:sidebar-storage:migration")).toBe("v2")

    localStorage.setItem("underleaf:sidebar-favorites", JSON.stringify(["after-marker"]))
    localStorage.setItem("underleaf:sidebar-width", "400")
    expect(getPinnedDraftIds()).toEqual(["before-marker"])
    expect(getSidebarWidth()).toBe(380)
  })

  it("falls back when storage is unavailable and remains safe during SSR", () => {
    const unavailableStorage = {
      getItem: () => { throw new Error("storage unavailable") },
      setItem: () => { throw new Error("storage unavailable") },
      removeItem: () => { throw new Error("storage unavailable") },
    }
    const repository = createSidebarStorageRepository({ kind: "account", id: "account-a" }, unavailableStorage)
    expect(repository.read("pinnedDraftIds", ["fallback"])).toEqual(["fallback"])
    expect(() => repository.write("pinnedDraftIds", ["ignored"])).not.toThrow()

    vi.stubGlobal("window", undefined)
    try {
      const ssrRepository = createSidebarStorageRepository({ kind: "account", id: "account-a" })
      expect(ssrRepository.read("sidebarVisibility", true)).toBe(true)
      expect(() => ssrRepository.write("sidebarVisibility", false)).not.toThrow()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("workspace width storage", () => {
  it("defaults the right workspace panel to 400px when unset", async () => {
    const { getWorkspaceWidth } = await import("./sidebar-storage")
    expect(getWorkspaceWidth()).toBe(400)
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

  it("uses the shared width policy for the left workspace", () => {
    setLeftWorkspaceWidth(100)
    expect(getLeftWorkspaceWidth()).toBe(340)
    setLeftWorkspaceWidth(999)
    expect(getLeftWorkspaceWidth()).toBe(999)
  })
})
