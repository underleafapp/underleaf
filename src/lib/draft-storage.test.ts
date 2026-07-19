import { describe, it, expect, beforeEach, afterEach } from "vitest"
import "fake-indexeddb/auto"
import {
  openDB,
  saveDraft,
  loadDraft,
  loadDraftMetas,
  deleteDraft,
  saveVersionSnapshot,
  getVersionSnapshots,
  getMaxDrafts,
  isQuotaError,
  isDataCloneError,
  StorageError,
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
    for (const store of ["drafts", "images", "versions"]) {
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
    it("creates database with three object stores", async () => {
      const db = await openDB()
      expect(db.objectStoreNames.contains("drafts")).toBe(true)
      expect(db.objectStoreNames.contains("images")).toBe(true)
      expect(db.objectStoreNames.contains("versions")).toBe(true)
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
})
