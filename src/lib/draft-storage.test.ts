import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import "fake-indexeddb/auto"
import {
  openDB,
  saveDraft,
  loadDraft,
  loadLatestDraft,
  loadDraftMetas,
  deleteDraft,
  renameDraft,
  duplicateDraft,
  saveVersionSnapshot,
  getVersionSnapshots,
  getGlobalVersionMetas,
  getMaxDrafts,
  isQuotaError,
  isDataCloneError,
  StorageError,
  cacheChatSession,
  getCachedChatSession,
  deleteCachedChatSession,
} from "./draft-storage"

function makeBlock(id: string, type: string = "section") {
  return { id, type, data: { heading: "H", content: "C" } } as any
}

function makeImageBlock(id: string): any {
  return {
    id,
    type: "image",
    data: { file: new File(["data"], "test.png", { type: "image/png" }), preview: "", caption: "", width: "100%" },
  }
}

describe("draft-storage", () => {
  beforeEach(async () => {
    const db = await openDB()
      for (const store of ["drafts", "images", "versions", "chat-cache"]) {
      const tx = db.transaction(store, "readwrite")
      tx.objectStore(store).clear()
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
    }
    db.close()
  })

  afterEach(() => {
    indexedDB.deleteDatabase("underleaf-drafts")
  })

  describe("openDB", () => {
    it("creates database with four object stores", async () => {
      const db = await openDB()
      expect(db.objectStoreNames.contains("drafts")).toBe(true)
      expect(db.objectStoreNames.contains("images")).toBe(true)
      expect(db.objectStoreNames.contains("versions")).toBe(true)
      expect(db.objectStoreNames.contains("chat-cache")).toBe(true)
      db.close()
    })
  })

  describe("saveDraft and loadDraft", () => {
    it("saves and loads a draft", async () => {
      const blocks = [makeBlock("1"), makeBlock("2")]
      await saveDraft("draft-1", "Test Draft", { pageNumbers: true } as any, blocks, "1", "blank", undefined, 5)

      const loaded = await loadDraft("draft-1")
      expect(loaded).not.toBeNull()
      expect(loaded!.title).toBe("Test Draft")
      expect(loaded!.blocks.length).toBe(2)
      expect(loaded!.selectedId).toBe("1")
      expect(loaded!.template).toBe("blank")
    })

    it("returns null for non-existent draft", async () => {
      expect(await loadDraft("nonexistent")).toBeNull()
    })

    it("handles image blocks", async () => {
      const imgBlock = makeImageBlock("img1")
      await saveDraft("draft-img", "With Image", {} as any, [imgBlock], null)

      const loaded = await loadDraft("draft-img")
      expect(loaded).not.toBeNull()
      expect(loaded!.blocks.length).toBe(1)
      expect(loaded!.blocks[0].type).toBe("image")
    })

    it("retains custom block names and disabled status after serialization", async () => {
      const block1 = { ...makeBlock("1"), name: "Custom Section Name", disabled: true }
      const block2 = { ...makeImageBlock("img2"), name: "Custom Image Name", disabled: false }
      await saveDraft("draft-custom-fields", "Custom Fields", {} as any, [block1, block2], null)

      const loaded = await loadDraft("draft-custom-fields")
      expect(loaded).not.toBeNull()
      expect(loaded!.blocks[0].name).toBe("Custom Section Name")
      expect(loaded!.blocks[0].disabled).toBe(true)
      expect(loaded!.blocks[1].name).toBe("Custom Image Name")
      expect(loaded!.blocks[1].disabled).toBe(false)
    })
  })

  describe("loadDraftMetas", () => {
    it("returns drafts sorted by updatedAt desc", async () => {
      await saveDraft("a", "A", {} as any, [], null)
      await new Promise(r => setTimeout(r, 10))
      await saveDraft("b", "B", {} as any, [], null)

      const metas = await loadDraftMetas()
      expect(metas.length).toBe(2)
      expect(metas[0].title).toBe("B")
      expect(metas[1].title).toBe("A")
    })

    it("returns empty array when no drafts", async () => {
      expect(await loadDraftMetas()).toEqual([])
    })
  })

  describe("deleteDraft", () => {
    it("deletes a draft", async () => {
      await saveDraft("del-id", "To Delete", {} as any, [makeBlock("1")], null)
      expect(await loadDraft("del-id")).not.toBeNull()

      await deleteDraft("del-id")
      expect(await loadDraft("del-id")).toBeNull()
    })

    it("handles deleting non-existent draft", async () => {
      await expect(deleteDraft("nonexistent")).resolves.not.toThrow()
    })
  })

  describe("version snapshots", () => {
    it("saves and retrieves version snapshots", async () => {
      const blocks = [makeBlock("1")]
      await saveVersionSnapshot("draft-v", "Version 1", blocks, "1", {} as any)

      const snaps = await getVersionSnapshots("draft-v")
      expect(snaps.length).toBe(1)
      expect(snaps[0].title).toBe("Version 1")
      expect(snaps[0].blockCount).toBe(1)
    })

    it("returns empty for draft with no versions", async () => {
      expect(await getVersionSnapshots("no-versions")).toEqual([])
    })

    it("enforces max 50 versions per draft", async () => {
      for (let i = 0; i < 55; i++) {
        await saveVersionSnapshot("draft-max", `V${i}`, [], null, {} as any)
      }
      const snaps = await getVersionSnapshots("draft-max")
      expect(snaps.length).toBeLessThanOrEqual(50)
    })
  })

  describe("getMaxDrafts", () => {
    it("returns 5 for anonymous", () => expect(getMaxDrafts("anonymous")).toBe(5))
    it("returns 10 for free", () => expect(getMaxDrafts("free")).toBe(10))
    it("returns 50 for premium", () => expect(getMaxDrafts("premium")).toBe(50))
    it("defaults to 5 for unknown plan", () => expect(getMaxDrafts("unknown")).toBe(5))
  })

  describe("error helpers", () => {
    it("isQuotaError detects QuotaExceededError", () => {
      const err = new DOMException("quota", "QuotaExceededError")
      expect(isQuotaError(err)).toBe(true)
    })

    it("isQuotaError returns false for other errors", () => {
      expect(isQuotaError(new Error("generic"))).toBe(false)
    })

    it("isDataCloneError detects DataCloneError", () => {
      const err = new DOMException("clone", "DataCloneError")
      expect(isDataCloneError(err)).toBe(true)
    })

    it("isDataCloneError returns false for other errors", () => {
      expect(isDataCloneError(new Error("generic"))).toBe(false)
    })
  })

  describe("StorageError", () => {
    it("has correct name and message", () => {
      const err = new StorageError("test error", new Error("cause"))
      expect(err.name).toBe("StorageError")
      expect(err.message).toBe("test error")
      expect(err.cause).toBeInstanceOf(Error)
    })
  })

  describe("chat cache", () => {
    it("caches and retrieves a chat session", async () => {
      const data = {
        entries: [{ id: "1", type: "message" as const, role: "user" as const, content: "hello" }],
        sessionName: "Test Chat",
        status: "idle",
        currentQuestion: null,
      }
      await cacheChatSession("session-1", data)
      const cached = await getCachedChatSession("session-1")
      expect(cached).not.toBeNull()
      expect(cached!.entries).toEqual(data.entries)
      expect(cached!.sessionName).toBe("Test Chat")
      expect(cached!.updatedAt).toBeGreaterThan(0)
    })

    it("returns null for missing session", async () => {
      const cached = await getCachedChatSession("nonexistent")
      expect(cached).toBeNull()
    })

    it("deletes a cached session", async () => {
      await cacheChatSession("session-2", {
        entries: [],
        sessionName: "Test",
        status: "idle",
        currentQuestion: null,
      })
      await deleteCachedChatSession("session-2")
      const cached = await getCachedChatSession("session-2")
      expect(cached).toBeNull()
    })

    it("overwrites existing cache on re-cache", async () => {
      await cacheChatSession("session-3", {
        entries: [{ id: "1", type: "message" as const, role: "user" as const, content: "first" }],
        sessionName: "First",
        status: "idle",
        currentQuestion: null,
      })
      await cacheChatSession("session-3", {
        entries: [{ id: "2", type: "message" as const, role: "assistant" as const, content: "second" }],
        sessionName: "Second",
        status: "idle",
        currentQuestion: null,
      })
      const cached = await getCachedChatSession("session-3")
      expect(cached!.entries).toHaveLength(1)
      expect((cached!.entries[0] as any).content).toBe("second")
      expect(cached!.sessionName).toBe("Second")
    })

    it("caches multiple independent sessions", async () => {
      await cacheChatSession("multi-a", {
        entries: [{ id: "a1", type: "message" as const, role: "user" as const, content: "from A" }],
        sessionName: "Session A",
        status: "idle",
        currentQuestion: null,
      })
      await cacheChatSession("multi-b", {
        entries: [{ id: "b1", type: "message" as const, role: "user" as const, content: "from B" }],
        sessionName: "Session B",
        status: "idle",
        currentQuestion: null,
      })
      const a = await getCachedChatSession("multi-a")
      const b = await getCachedChatSession("multi-b")
      expect((a!.entries[0] as any).content).toBe("from A")
      expect((b!.entries[0] as any).content).toBe("from B")
    })
  })

  describe("loadLatestDraft", () => {
    it("returns the most recently updated draft", async () => {
      await saveDraft("old", "Old", {} as any, [makeBlock("1")], null)
      await new Promise(r => setTimeout(r, 10))
      await saveDraft("new", "New", {} as any, [makeBlock("2")], null)

      const latest = await loadLatestDraft()
      expect(latest).not.toBeNull()
      expect(latest!.title).toBe("New")
      expect(latest!.id).toBe("new")
    })

    it("returns null when no drafts exist", async () => {
      expect(await loadLatestDraft()).toBeNull()
    })
  })

  describe("renameDraft", () => {
    it("renames an existing draft", async () => {
      await saveDraft("rename-me", "Original", {} as any, [makeBlock("1")], null)
      await renameDraft("rename-me", "Renamed")
      const loaded = await loadDraft("rename-me")
      expect(loaded!.title).toBe("Renamed")
    })

    it("throws when draft does not exist", async () => {
      await expect(renameDraft("nonexistent", "New Name")).rejects.toThrow("Draft not found")
    })
  })

  describe("duplicateDraft", () => {
    it("duplicates an existing draft with (copy) suffix", async () => {
      const blocks = [makeBlock("1"), makeBlock("2")]
      await saveDraft("original", "My Draft", {} as any, blocks, "1", "blank", "session-1")
      const newId = await duplicateDraft("original")

      expect(newId).not.toBe("original")
      const copy = await loadDraft(newId)
      expect(copy).not.toBeNull()
      expect(copy!.title).toBe("My Draft (copy)")
      expect(copy!.blocks).toHaveLength(2)
      expect(copy!.template).toBe("blank")
      expect(copy!.agentSessionId).toBe("session-1")
    })

    it("throws when source draft does not exist", async () => {
      await expect(duplicateDraft("nonexistent")).rejects.toThrow("Draft not found")
    })
  })

  describe("deleteDraft with images", () => {
    it("cleans up associated images when deleting a draft", async () => {
      const imgBlock = makeImageBlock("img-to-clean")
      await saveDraft("with-img", "With Image", {} as any, [imgBlock], null)

      const db = await openDB()
      const tx = db.transaction("images", "readonly")
      const imgCount = await new Promise<number>((resolve) => {
        const req = tx.objectStore("images").count()
        req.onsuccess = () => resolve(req.result as number)
      })
      db.close()
      expect(imgCount).toBeGreaterThan(0)

      await deleteDraft("with-img")

      const db2 = await openDB()
      const tx2 = db2.transaction("images", "readonly")
      const remaining = await new Promise<number>((resolve) => {
        const req2 = tx2.objectStore("images").count()
        req2.onsuccess = () => resolve(req2.result as number)
      })
      db2.close()
      expect(remaining).toBe(0)
    })
  })

  describe("saveDraft image cleanup", () => {
    it("removes stale images when saving with updated image blocks", async () => {
      const img1 = makeImageBlock("img-old")
      await saveDraft("img-clean", "Test", {} as any, [img1], null)

      const img2 = makeImageBlock("img-new")
      await saveDraft("img-clean", "Test", {} as any, [img2], null)

      const db = await openDB()
      const tx = db.transaction("images", "readonly")
      const keys = await new Promise<string[]>((resolve) => {
        const req = tx.objectStore("images").getAllKeys()
        req.onsuccess = () => resolve(req.result as string[])
      })
      db.close()
      expect(keys).toEqual(["img-new"])
    })
  })

  describe("saveDraft with metadata", () => {
    it("saves template and agentSessionId", async () => {
      await saveDraft("meta-test", "Meta", {} as any, [], null, "lab-report", "session-abc")
      const loaded = await loadDraft("meta-test")
      expect(loaded!.template).toBe("lab-report")
      expect(loaded!.agentSessionId).toBe("session-abc")
    })
  })

  describe("loadDraftMetas", () => {
    it("includes block count in results", async () => {
      await saveDraft("count-test", "Count", {} as any, [makeBlock("a"), makeBlock("b"), makeBlock("c")], null)
      const metas = await loadDraftMetas()
      const meta = metas.find(m => m.id === "count-test")
      expect(meta?.blockCount).toBe(3)
    })

    it("returns empty array when database is empty", async () => {
      const metas = await loadDraftMetas()
      expect(metas).toEqual([])
    })
  })

  describe("getGlobalVersionMetas", () => {
    it("returns empty when no versions exist", async () => {
      expect(await getGlobalVersionMetas()).toEqual([])
    })

    it("returns versions across multiple drafts", async () => {
      const v1 = { id: "gv1", draftId: "d1", timestamp: 1000, title: "V1", blockCount: 0, data: { blocks: [], title: "", selectedId: null, pdfOptions: {} as any } }
      const v2 = { id: "gv2", draftId: "d2", timestamp: 2000, title: "V2", blockCount: 0, data: { blocks: [], title: "", selectedId: null, pdfOptions: {} as any } }
      const db = await openDB()
      const tx = db.transaction("versions", "readwrite")
      tx.objectStore("versions").put(v1)
      tx.objectStore("versions").put(v2)
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()

      const metas = await getGlobalVersionMetas()
      expect(metas).toHaveLength(2)
    })
  })

  describe("saveVersionSnapshot data integrity", () => {
    it("stores serialized blocks with data intact", async () => {
      const blocks = [makeBlock("b1", "code")]
      await saveVersionSnapshot("integrity-draft", "Snapshot", blocks, "b1", { pageNumbers: false } as any)

      const snaps = await getVersionSnapshots("integrity-draft")
      expect(snaps[0].data.title).toBe("Snapshot")
      expect(snaps[0].data.selectedId).toBe("b1")
      expect(snaps[0].data.pdfOptions).toMatchObject({ pageNumbers: false })
      expect(snaps[0].data.blocks).toHaveLength(1)
    })
  })

  describe("cacheChatSession TTL", () => {
    it("returns null for expired cache entries by seeding old data", async () => {
      const oldTimestamp = Date.now() - 25 * 60 * 60 * 1000
      const db = await openDB()
      const tx = db.transaction("chat-cache", "readwrite")
      tx.objectStore("chat-cache").put({
        sessionId: "old-session",
        entries: [],
        sessionName: "Old",
        status: "idle",
        currentQuestion: null,
        updatedAt: oldTimestamp,
      })
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()

      const cached = await getCachedChatSession("old-session")
      expect(cached).toBeNull()
    })

    it("returns data before TTL expiry", async () => {
      const recentTimestamp = Date.now() - 23 * 60 * 60 * 1000
      const db = await openDB()
      const tx = db.transaction("chat-cache", "readwrite")
      tx.objectStore("chat-cache").put({
        sessionId: "fresh-session",
        entries: [],
        sessionName: "Fresh",
        status: "idle",
        currentQuestion: null,
        updatedAt: recentTimestamp,
      })
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()

      const cached = await getCachedChatSession("fresh-session")
      expect(cached).not.toBeNull()
      expect(cached!.sessionName).toBe("Fresh")
    })
  })

  describe("duplicateDraft with images", () => {
    it("copies image blocks too", async () => {
      const img = makeImageBlock("img-copy-me")
      await saveDraft("src", "Source", {} as any, [img], null)
      const newId = await duplicateDraft("src")
      const copy = await loadDraft(newId)
      expect(copy!.blocks[0].type).toBe("image")
    })
  })
})
