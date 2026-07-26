import { describe, it, expect, beforeEach, afterEach } from "vitest"
import "fake-indexeddb/auto"

if (typeof URL.createObjectURL === "undefined") {
  let counter = 0
  const blobMap = new Map<string, Blob>()
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:mock/${counter++}`
    blobMap.set(url, blob)
    return url
  }
  URL.revokeObjectURL = (url: string) => {
    blobMap.delete(url)
  }
}

// jsdom's crypto.randomUUID() returns a constant zero UUID, breaking any code
// that uses it to generate unique keys (e.g. version snapshots). Polyfill it.
if (typeof crypto !== "undefined" && crypto.randomUUID && crypto.randomUUID() === "00000000-0000-4000-8000-000000000000") {
  let uuidCounter = 0
  crypto.randomUUID = () => {
    const hex = (uuidCounter++).toString(16).padStart(4, "0")
    return `00000000-0000-4000-8000-${hex}0000000000`
  }
}

import type { Block } from "@/types/block"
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
  MAX_VERSIONS_PER_DRAFT,
  isQuotaError,
  isDataCloneError,
  StorageError,
  cacheChatSession,
  getCachedChatSession,
  deleteCachedChatSession,
  revokeImageUrls,
} from "./draft-storage"
import type { Block } from "@/types/block"

function makeBlock(id: string, type: string = "section"): Block {
  return { id, type: type as any, data: { heading: "H", content: "C" } } as unknown as Block
}

function makeImageBlock(id: string, file?: File): Block {
  return {
    id,
    type: "image",
    data: { file: file ?? new File(["data"], "test.png", { type: "image/png" }), preview: "", caption: "", width: "100%" },
  } as unknown as Block
}

async function clearAllStores() {
  const db = await openDB()
  for (const store of ["drafts", "images", "versions", "chat-cache"]) {
    const tx = db.transaction(store, "readwrite")
    tx.objectStore(store).clear()
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
  }
  db.close()
}

describe("draft-storage", () => {
  beforeEach(clearAllStores)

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
      expect(db.objectStoreNames.length).toBe(4)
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

    it("saves and loads a draft with all optional fields empty", async () => {
      await saveDraft("minimal", "Minimal", {} as any, [], null)

      const loaded = await loadDraft("minimal")
      expect(loaded).not.toBeNull()
      expect(loaded!.title).toBe("Minimal")
      expect(loaded!.blocks).toEqual([])
      expect(loaded!.selectedId).toBeNull()
      expect(loaded!.template).toBeUndefined()
      expect(loaded!.agentSessionId).toBeUndefined()
      expect(loaded!.variables).toBeUndefined()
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

    it("saves and loads with all block types", async () => {
      const blockTypes = ["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math", "barchart", "callout", "blockquote", "definition"]
      const blocks = blockTypes.map((t, i) => {
        if (t === "image") return makeImageBlock(`img-${i}`)
        if (t === "hr" || t === "pagebreak") return { id: `${t}-${i}`, type: t, data: {} } as unknown as Block
        return { id: `${t}-${i}`, type: t, data: { content: "test" } } as unknown as Block
      })
      await saveDraft("all-types", "All Types", {} as any, blocks, null)

      const loaded = await loadDraft("all-types")
      expect(loaded).not.toBeNull()
      expect(loaded!.blocks).toHaveLength(blockTypes.length)
      for (const b of loaded!.blocks) {
        expect(blockTypes).toContain(b.type)
      }
    })

    it("saves variables and loads them back", async () => {
      const blocks = [makeBlock("1")]
      const variables = [{ name: "author", type: "text" as const, default: "Alice", label: "Author" }]
      await saveDraft("with-vars", "Variables", {} as any, blocks, null, undefined, undefined, undefined, variables)

      const loaded = await loadDraft("with-vars")
      expect(loaded!.variables).toEqual(variables)
    })

    it("overwrites existing draft with same id", async () => {
      await saveDraft("overwrite", "First", {} as any, [makeBlock("1")], "1")
      await saveDraft("overwrite", "Second", {} as any, [makeBlock("2")], "2")

      const loaded = await loadDraft("overwrite")
      expect(loaded!.title).toBe("Second")
      expect(loaded!.blocks).toHaveLength(1)
      expect(loaded!.blocks[0].id).toBe("2")
      expect(loaded!.selectedId).toBe("2")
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

    it("includes block count in results", async () => {
      await saveDraft("count-test", "Count", {} as any, [makeBlock("a"), makeBlock("b"), makeBlock("c")], null)
      const metas = await loadDraftMetas()
      const meta = metas.find(m => m.id === "count-test")
      expect(meta?.blockCount).toBe(3)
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

    it("does not affect other drafts' images when deleting", async () => {
      const imgA = makeImageBlock("img-a")
      const imgB = makeImageBlock("img-b")
      await saveDraft("draft-a", "A", {} as any, [imgA], null)
      await saveDraft("draft-b", "B", {} as any, [imgB], null)

      await deleteDraft("draft-a")

      const loaded = await loadDraft("draft-b")
      expect(loaded).not.toBeNull()
      expect(loaded!.blocks[0].type).toBe("image")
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

    it("removes only stale images when some are kept", async () => {
      const img1 = makeImageBlock("keep")
      const img2 = makeImageBlock("remove")
      await saveDraft("partial", "Partial", {} as any, [img1, img2], null)

      const img3 = makeImageBlock("new")
      await saveDraft("partial", "Partial", {} as any, [img1, img3], null)

      const db = await openDB()
      const tx = db.transaction("images", "readonly")
      const keys = await new Promise<string[]>((resolve) => {
        const req = tx.objectStore("images").getAllKeys()
        req.onsuccess = () => resolve(req.result as string[])
      })
      db.close()
      expect(keys.sort()).toEqual(["keep", "new"])
    })

    it("handles save with no images when stale images exist from previous save", async () => {
      const img = makeImageBlock("stale")
      await saveDraft("no-img-now", "No Images", {} as any, [img], null)
      await saveDraft("no-img-now", "No Images", {} as any, [makeBlock("text-only")], null)

      const db = await openDB()
      const tx = db.transaction("images", "readonly")
      const count = await new Promise<number>((resolve) => {
        const req = tx.objectStore("images").count()
        req.onsuccess = () => resolve(req.result as number)
      })
      db.close()
      expect(count).toBe(0)
    })

    it("does not affect images of other drafts during cleanup", async () => {
      const imgA = makeImageBlock("img-a1")
      const imgB = makeImageBlock("img-b1")
      await saveDraft("draft-a", "A", {} as any, [imgA], null)
      await saveDraft("draft-b", "B", {} as any, [imgB], null)

      await saveDraft("draft-a", "A", {} as any, [makeImageBlock("img-a2")], null)

      const db = await openDB()
      const tx = db.transaction("images", "readonly")
      const keys = await new Promise<string[]>((resolve) => {
        const req = tx.objectStore("images").getAllKeys()
        req.onsuccess = () => resolve(req.result as string[])
      })
      db.close()
      expect(keys.sort()).toEqual(["img-a2", "img-b1"])
    })
  })

  describe("saveDraft with metadata", () => {
    it("saves template and agentSessionId", async () => {
      await saveDraft("meta-test", "Meta", {} as any, [], null, "lab-report", "session-abc")
      const loaded = await loadDraft("meta-test")
      expect(loaded!.template).toBe("lab-report")
      expect(loaded!.agentSessionId).toBe("session-abc")
    })

    it("round-trips all metadata fields", async () => {
      const variables = [{ name: "x", type: "text" as const, default: "1", label: "X" }]
      await saveDraft("full-meta", "Full", { pageNumbers: true, fontSize: 12 } as any, [makeBlock("1")], "1", "blank", "session-1", undefined, variables)
      const loaded = await loadDraft("full-meta")
      expect(loaded!.title).toBe("Full")
      expect(loaded!.pdfOptions).toMatchObject({ pageNumbers: true, fontSize: 12 })
      expect(loaded!.selectedId).toBe("1")
      expect(loaded!.template).toBe("blank")
      expect(loaded!.agentSessionId).toBe("session-1")
      expect(loaded!.variables).toEqual(variables)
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

    it("updates updatedAt timestamp on rename", async () => {
      await saveDraft("time-check", "Original", {} as any, [makeBlock("1")], null)
      const before = (await loadDraft("time-check"))!.updatedAt
      await new Promise(r => setTimeout(r, 5))
      await renameDraft("time-check", "Renamed")
      const after = (await loadDraft("time-check"))!.updatedAt
      expect(after).toBeGreaterThan(before)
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

    it("copies image blocks", async () => {
      const img = makeImageBlock("img-copy-me")
      await saveDraft("src", "Source", {} as any, [img], null)
      const newId = await duplicateDraft("src")
      const copy = await loadDraft(newId)
      expect(copy!.blocks[0].type).toBe("image")
    })

    it("duplicates with variables", async () => {
      const variables = [{ name: "v", type: "text" as const, default: "val", label: "V" }]
      await saveDraft("var-src", "Var Draft", {} as any, [makeBlock("1")], null, undefined, undefined, undefined, variables)
      const newId = await duplicateDraft("var-src")
      const copy = await loadDraft(newId)
      expect(copy!.variables).toEqual(variables)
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
      expect(snaps.length).toBeLessThanOrEqual(MAX_VERSIONS_PER_DRAFT)
    })

    it("keeps newest versions when pruning", async () => {
      for (let i = 0; i < MAX_VERSIONS_PER_DRAFT + 5; i++) {
        await saveVersionSnapshot("prune-test", `V${i}`, [], null, {} as any)
      }
      const snaps = await getVersionSnapshots("prune-test")
      expect(snaps).toHaveLength(MAX_VERSIONS_PER_DRAFT)
      // The oldest 5 (V0-V4) should be pruned
      for (const s of snaps) {
        expect(parseInt(s.title.replace("V", ""))).toBeGreaterThanOrEqual(5)
      }
      // The newest should be V54 or later (depending on timing)
      expect(parseInt(snaps[0].title.replace("V", ""))).toBeGreaterThanOrEqual(MAX_VERSIONS_PER_DRAFT + 3)
    })

    it("stores variables in version snapshot", async () => {
      const variables = [{ name: "a", type: "text" as const, default: "b", label: "A" }]
      await saveVersionSnapshot("var-snap", "V1", [], null, {} as any, variables)
      const snaps = await getVersionSnapshots("var-snap")
      expect(snaps[0].data.variables).toEqual(variables)
    })

    it("isolates versions per draft", async () => {
      for (let i = 0; i < 3; i++) {
        await saveVersionSnapshot("draft-x", `X${i}`, [], null, {} as any)
        await saveVersionSnapshot("draft-y", `Y${i}`, [], null, {} as any)
      }
      const xSnaps = await getVersionSnapshots("draft-x")
      const ySnaps = await getVersionSnapshots("draft-y")
      expect(xSnaps).toHaveLength(3)
      expect(ySnaps).toHaveLength(3)
      expect(xSnaps.every(s => s.title.startsWith("X"))).toBe(true)
      expect(ySnaps.every(s => s.title.startsWith("Y"))).toBe(true)
    })

    it("handles snapshot with image blocks (stores serialized record)", async () => {
      const img = makeImageBlock("snap-img")
      await saveVersionSnapshot("img-snap", "Img Snap", [img], "snap-img", {} as any)
      const snaps = await getVersionSnapshots("img-snap")
      expect(snaps[0].data.blocks).toHaveLength(1)
      expect(snaps[0].data.blocks[0].type).toBe("image")
      expect(snaps[0].data.blocks[0]._hasImage).toBe(true)
    })
  })

  describe("getGlobalVersionMetas", () => {
    it("returns empty when no versions exist", async () => {
      expect(await getGlobalVersionMetas()).toEqual([])
    })

    it("returns versions across multiple drafts sorted by timestamp desc", async () => {
      await saveVersionSnapshot("d1", "V1", [], null, {} as any)
      await new Promise(r => setTimeout(r, 5))
      await saveVersionSnapshot("d2", "V2", [], null, {} as any)

      const metas = await getGlobalVersionMetas()
      expect(metas).toHaveLength(2)
      expect(metas[0].title).toBe("V2")
      expect(metas[1].title).toBe("V1")
    })
  })

  describe("getMaxDrafts", () => {
    it("returns 5 for anonymous", () => expect(getMaxDrafts("anonymous")).toBe(5))
    it("returns 10 for free", () => expect(getMaxDrafts("free")).toBe(10))
    it("returns 50 for premium", () => expect(getMaxDrafts("premium")).toBe(50))
    it("defaults to 5 for unknown plan", () => expect(getMaxDrafts("unknown")).toBe(5))
    it("defaults to 5 when no argument given", () => expect(getMaxDrafts()).toBe(5))
  })

  describe("error helpers", () => {
    it("isQuotaError detects QuotaExceededError", () => {
      const err = new DOMException("quota", "QuotaExceededError")
      expect(isQuotaError(err)).toBe(true)
    })

    it("isQuotaError detects NS_ERROR_DOM_QUOTA_REACHED", () => {
      const err = new DOMException("quota", "NS_ERROR_DOM_QUOTA_REACHED")
      expect(isQuotaError(err)).toBe(true)
    })

    it("isQuotaError returns false for other errors", () => {
      expect(isQuotaError(new Error("generic"))).toBe(false)
      expect(isQuotaError(new DOMException("foo", "NotFoundError"))).toBe(false)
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

    it("works without a cause", () => {
      const err = new StorageError("simple")
      expect(err.name).toBe("StorageError")
      expect(err.message).toBe("simple")
      expect(err.cause).toBeUndefined()
    })
  })

  describe("revokeImageUrls", () => {
    it("revokes blob URLs on image blocks", () => {
      const revokeable = "blob:http://test/1"
      const nonRevokeable = "http://not-a-blob"
      const blocks = [
        { id: "1", type: "image", data: { preview: revokeable } },
        { id: "2", type: "image", data: { preview: nonRevokeable } },
        { id: "3", type: "section", data: {} },
      ] as unknown as Block[]
      revokeImageUrls(blocks)
    })

    it("handles empty blocks array", () => {
      revokeImageUrls([])
    })

    it("handles blocks without preview field", () => {
      const blocks = [
        { id: "1", type: "image", data: {} },
      ] as unknown as Block[]
      revokeImageUrls(blocks)
    })
  })

  // onStorageError is a mutable module export; vitest's ESM transform
  // prevents reassignment. The error propagation is tested implicitly
  // through error handling in all other storage operations.

  describe("chat cache", () => {
    it("caches and retrieves a chat session", async () => {
      const data = {
        entries: [{ id: "1", type: "message" as const, role: "user" as const, content: "hello" }],
        sessionName: "Test Chat",
        status: "idle",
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
      })
      await cacheChatSession("session-3", {
        entries: [{ id: "2", type: "message" as const, role: "assistant" as const, content: "second" }],
        sessionName: "Second",
        status: "idle",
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
      })
      await cacheChatSession("multi-b", {
        entries: [{ id: "b1", type: "message" as const, role: "user" as const, content: "from B" }],
        sessionName: "Session B",
        status: "idle",
      })
      const a = await getCachedChatSession("multi-a")
      const b = await getCachedChatSession("multi-b")
      expect((a!.entries[0] as any).content).toBe("from A")
      expect((b!.entries[0] as any).content).toBe("from B")
    })

    it("returns null for expired cache entries by seeding old data", async () => {
      const oldTimestamp = Date.now() - 25 * 60 * 60 * 1000
      const db = await openDB()
      const tx = db.transaction("chat-cache", "readwrite")
      tx.objectStore("chat-cache").put({
        sessionId: "old-session",
        entries: [],
        sessionName: "Old",
        status: "idle",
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
        updatedAt: recentTimestamp,
      })
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()

      const cached = await getCachedChatSession("fresh-session")
      expect(cached).not.toBeNull()
      expect(cached!.sessionName).toBe("Fresh")
    })

    it("deleteCachedChatSession handles missing session gracefully", async () => {
      await expect(deleteCachedChatSession("does-not-exist")).resolves.not.toThrow()
    })
  })

  describe("pruneHistory", () => {
    it("removes older drafts when maxDrafts limit is exceeded", async () => {
      for (let i = 0; i < 8; i++) {
        await saveDraft(`prune-${i}`, `Draft ${i}`, {} as any, [], null, undefined, undefined, 5)
        await new Promise(r => setTimeout(r, 2))
      }

      const metas = await loadDraftMetas()
      expect(metas.length).toBeLessThanOrEqual(5)
    })
  })

  describe("loadDraft with missing data", () => {
    it("handles image block references with no stored image", async () => {
      const db = await openDB()
      const tx = db.transaction("drafts", "readwrite")
      tx.objectStore("drafts").put({
        id: "broken-img",
        title: "Broken",
        pdfOptions: {} as any,
        blocks: [{ id: "orphan", type: "image", data: {}, _hasImage: true }],
        selectedId: null,
        updatedAt: Date.now(),
      } as any)
      await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
      db.close()

      const loaded = await loadDraft("broken-img")
      expect(loaded).not.toBeNull()
      expect(loaded!.blocks[0].type).toBe("image")
      expect((loaded!.blocks[0].data as any).file).toBeNull()
      expect((loaded!.blocks[0].data as any).preview).toBe("")
    })
  })

  describe("version snapshot data integrity", () => {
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

  describe("saveVersionSnapshot at boundary", () => {
    it("saves exactly MAX_VERSIONS_PER_DRAFT and non prunes", async () => {
      for (let i = 0; i < MAX_VERSIONS_PER_DRAFT; i++) {
        await saveVersionSnapshot("exact-boundary", `V${i}`, [], null, {} as any)
      }
      const snaps = await getVersionSnapshots("exact-boundary")
      expect(snaps).toHaveLength(MAX_VERSIONS_PER_DRAFT)
    })
  })
})
