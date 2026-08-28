import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => {
  server.resetHandlers()
  testDb.reset()
})
afterAll(() => server.close())

describe("Folder API Endpoints", () => {
  it("POST /api/folders creates a new folder", async () => {
    testDb.currentUserId = "folder-creator"
    const res = await fetch("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "folder-creator" },
      body: JSON.stringify({ name: "Research", color: "blue" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.folder).toBeDefined()
    expect(data.folder.name).toBe("Research")
    expect(data.folder.color).toBe("blue")
    expect(data.folder.parentId).toBeNull()
    expect(testDb.folders.has(data.folder.id)).toBe(true)
  })

  it("POST /api/folders creates nested subfolders", async () => {
    testDb.currentUserId = "nested-user"
    testDb.folders.set("parent-f", {
      id: "parent-f",
      name: "Parent",
      parentId: null,
      color: null,
      icon: null,
      createdAt: 100,
      updatedAt: 100,
      userId: "nested-user",
    })

    const res = await fetch("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "nested-user" },
      body: JSON.stringify({ name: "Child", parentId: "parent-f" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.folder.parentId).toBe("parent-f")
  })

  it("GET /api/folders lists user folders with docCount", async () => {
    testDb.currentUserId = "list-user"
    testDb.folders.set("f1", { id: "f1", name: "Folder A", parentId: null, color: "rose", icon: null, createdAt: 100, updatedAt: 100, userId: "list-user" })
    testDb.folders.set("f2", { id: "f2", name: "Folder B", parentId: null, color: "emerald", icon: null, createdAt: 200, updatedAt: 200, userId: "list-user" })
    testDb.drafts.set("d1", { id: "d1", title: "Doc 1", blocks: [], selectedId: null, pdfOptions: {} as any, updatedAt: 100, version: 1, userId: "list-user", folderId: "f1" })

    const res = await fetch("/api/folders", {
      headers: { "x-user-id": "list-user" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.folders).toHaveLength(2)
    const f1 = data.folders.find((f: any) => f.id === "f1")
    expect(f1.docCount).toBe(1)
    const f2 = data.folders.find((f: any) => f.id === "f2")
    expect(f2.docCount).toBe(0)
  })

  it("GET /api/folders/:id returns folder details, drafts and subfolders", async () => {
    testDb.currentUserId = "detail-user"
    testDb.folders.set("parent", { id: "parent", name: "Parent", parentId: null, color: null, icon: null, createdAt: 100, updatedAt: 100, userId: "detail-user" })
    testDb.folders.set("sub", { id: "sub", name: "Sub", parentId: "parent", color: null, icon: null, createdAt: 100, updatedAt: 100, userId: "detail-user" })
    testDb.drafts.set("d1", { id: "d1", title: "Doc in Parent", blocks: [], selectedId: null, pdfOptions: {} as any, updatedAt: 100, version: 1, userId: "detail-user", folderId: "parent" })

    const res = await fetch("/api/folders/parent", {
      headers: { "x-user-id": "detail-user" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.folder.name).toBe("Parent")
    expect(data.drafts).toHaveLength(1)
    expect(data.drafts[0].title).toBe("Doc in Parent")
    expect(data.subfolders).toHaveLength(1)
    expect(data.subfolders[0].name).toBe("Sub")
  })

  it("PUT /api/folders/:id updates folder name and color", async () => {
    testDb.currentUserId = "update-user"
    testDb.folders.set("f-update", { id: "f-update", name: "Old Name", parentId: null, color: "blue", icon: null, createdAt: 100, updatedAt: 100, userId: "update-user" })

    const res = await fetch("/api/folders/f-update", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-user-id": "update-user" },
      body: JSON.stringify({ name: "New Name", color: "amber" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.folder.name).toBe("New Name")
    expect(data.folder.color).toBe("amber")
    expect(testDb.folders.get("f-update")?.name).toBe("New Name")
  })

  it("DELETE /api/folders/:id unlinks drafts to parent on deletion", async () => {
    testDb.currentUserId = "del-user"
    testDb.folders.set("f-del", { id: "f-del", name: "To Delete", parentId: "grandparent", color: null, icon: null, createdAt: 100, updatedAt: 100, userId: "del-user" })
    testDb.drafts.set("doc-inside", { id: "doc-inside", title: "Doc", blocks: [], selectedId: null, pdfOptions: {} as any, updatedAt: 100, version: 1, userId: "del-user", folderId: "f-del" })

    const res = await fetch("/api/folders/f-del", {
      method: "DELETE",
      headers: { "x-user-id": "del-user" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    expect(testDb.folders.has("f-del")).toBe(false)
    expect(testDb.drafts.get("doc-inside")?.folderId).toBe("grandparent")
  })

  it("POST /api/drafts/move moves multiple documents to target folder", async () => {
    testDb.currentUserId = "mover"
    testDb.drafts.set("d1", { id: "d1", title: "D1", blocks: [], selectedId: null, pdfOptions: {} as any, updatedAt: 100, version: 1, userId: "mover", folderId: null })
    testDb.drafts.set("d2", { id: "d2", title: "D2", blocks: [], selectedId: null, pdfOptions: {} as any, updatedAt: 100, version: 1, userId: "mover", folderId: null })
    testDb.folders.set("dest-folder", { id: "dest-folder", name: "Target", parentId: null, color: null, icon: null, createdAt: 100, updatedAt: 100, userId: "mover" })

    const res = await fetch("/api/drafts/move", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "mover" },
      body: JSON.stringify({ draftIds: ["d1", "d2"], folderId: "dest-folder" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    expect(testDb.drafts.get("d1")?.folderId).toBe("dest-folder")
    expect(testDb.drafts.get("d2")?.folderId).toBe("dest-folder")
  })
})
