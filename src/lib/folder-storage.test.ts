import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockIsDesktop, mockLoadMetas, mockLoadDocument, mockSaveDocument, mockAuthState } = vi.hoisted(() => ({
  mockIsDesktop: vi.fn(() => true),
  mockLoadMetas: vi.fn(),
  mockLoadDocument: vi.fn(),
  mockSaveDocument: vi.fn(),
  mockAuthState: { effectiveUserId: "desktop-user", user: { id: "desktop-user" } },
}))

vi.mock("@/lib/desktop-env", () => ({ isDesktop: mockIsDesktop }))
vi.mock("@/editor/document/storage", () => ({
  isLocalDocumentPath: vi.fn(() => true),
  loadLocalDocumentMetas: mockLoadMetas,
  loadLocalDocumentV2: mockLoadDocument,
  saveLocalDocumentV2: mockSaveDocument,
}))
vi.mock("@/editor/document/repository", () => ({
  apiHeaders: vi.fn(() => ({})),
  DocumentRepositoryError: class DocumentRepositoryError extends Error {},
}))
vi.mock("@/lib/auth-store", () => ({
  useAuthStore: { getState: () => mockAuthState },
}))

import { deleteFolder, loadFolders } from "./folder-storage"

const KEY = "underleaf:local-folders:desktop-user"

describe("deleteFolder in desktop mode", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    mockIsDesktop.mockReturnValue(true)
    mockLoadMetas.mockResolvedValue([])
    mockAuthState.effectiveUserId = "desktop-user"
    mockAuthState.user = { id: "desktop-user" }
  })

  it("reparents direct child folders and documents instead of orphaning them", async () => {
    localStorage.setItem(KEY, JSON.stringify([
      { id: "parent", name: "Parent", parentId: null, color: null, icon: null, createdAt: 1, updatedAt: 1 },
      { id: "deleted", name: "Deleted", parentId: "parent", color: null, icon: null, createdAt: 1, updatedAt: 1 },
      { id: "child", name: "Child", parentId: "deleted", color: null, icon: null, createdAt: 1, updatedAt: 1 },
    ]))
    mockLoadMetas.mockResolvedValue([{ id: "/Documents/doc.underleaf", folderId: "deleted" }])
    mockLoadDocument.mockResolvedValue({
      ok: true,
      document: { id: "/Documents/doc.underleaf", folderId: "deleted" },
    })

    await deleteFolder("deleted", "move_to_parent")

    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]")).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "child", parentId: "parent" }),
    ]))
    expect(mockSaveDocument).toHaveBeenCalledWith(expect.objectContaining({ folderId: "parent" }))
  })

  it("rejects a missing local folder without modifying folder state", async () => {
    localStorage.setItem(KEY, JSON.stringify([
      { id: "existing", name: "Existing", parentId: null, color: null, icon: null, createdAt: 1, updatedAt: 1 },
    ]))

    await expect(deleteFolder("missing")).rejects.toThrow("Folder not found")
    expect(JSON.parse(localStorage.getItem(KEY) ?? "[]")).toHaveLength(1)
  })

  it("does not expose unscoped legacy folders to a signed-in account", async () => {
    localStorage.setItem("underleaf:local-folders", JSON.stringify([
      { id: "other-user-folder", name: "Private", parentId: null },
    ]))

    await expect(loadFolders()).resolves.toEqual([])
  })

  it("continues to read unscoped legacy folders for anonymous sessions", async () => {
    mockAuthState.effectiveUserId = "anonymous-user"
    mockAuthState.user = null
    localStorage.setItem("underleaf:local-folders", JSON.stringify([
      { id: "legacy-folder", name: "Offline", parentId: null },
    ]))

    await expect(loadFolders()).resolves.toEqual([expect.objectContaining({ id: "legacy-folder" })])
  })
})
