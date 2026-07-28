import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import type { Block } from "@/types/block"
import { defaultPdfOptions } from "@/lib/api"

if (typeof URL.createObjectURL === "undefined") {
  let counter = 0
  URL.createObjectURL = () => `blob:mock/${counter++}`
  URL.revokeObjectURL = () => {}
}

import {
  saveDraft,
  loadDraft,
  loadDraftMetas,
  loadLatestDraft,
  deleteDraft,
  renameDraft,
  duplicateDraft,
  saveVersionSnapshot,
  getVersionSnapshots,
  deleteVersionSnapshot,
  getSnapshotChain,
  restoreBlocksFromSnapshot,
  revokeImageUrls,
  getMaxDrafts,
  MAX_VERSIONS_PER_DRAFT,
  isQuotaError,
  isDataCloneError,
  isBlobStorageError,
  StorageError,
  cacheChatSession,
  getCachedChatSession,
  deleteCachedChatSession,
  snapshotThrottleMap,
} from "./draft-storage"
import type { VersionSnapshot } from "./draft-storage"

const opts = defaultPdfOptions

function makeBlock(id: string, type: string = "section"): Block {
  return { id, type: type as any, data: { heading: "H", content: "C" } } as unknown as Block
}

function makeImageBlock(id: string, file?: File): Block {
  return {
    id,
    type: "image",
    data: { file: file ?? new File(["data"], "test.png", { type: "image/png" }), preview: "blob:mock", caption: "", width: "100%" },
  } as unknown as Block
}

let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchSpy = vi.fn()
  vi.stubGlobal("fetch", fetchSpy)
  snapshotThrottleMap.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function mockFetchOnce(status: number, body: unknown) {
  fetchSpy.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    blob: () => Promise.resolve(new Blob(["img"])),
    headers: new Map(Object.entries({ "x-filename": "test.png" })),
  } as unknown as Response)
}

function mockImageFetch() {
  fetchSpy.mockResolvedValueOnce({
    ok: true,
    status: 200,
    blob: () => Promise.resolve(new Blob(["img-data"], { type: "image/png" })),
    headers: new Map(Object.entries({ "x-filename": "test.png" })),
  } as unknown as Response)
}

describe("draft-storage", () => {
  describe("saveDraft", () => {
    it("sends PUT request with serialized blocks", async () => {
      mockFetchOnce(200, { success: true, version: 1 })
      await saveDraft("draft-1", "Test", opts, [makeBlock("b1")], "b1")
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/drafts/draft-1")
      expect(req.method).toBe("PUT")
      const body = JSON.parse(req.body)
      expect(body.title).toBe("Test")
      expect(body.blocks).toHaveLength(1)
    })

    it("uploads image blocks to R2 before saving JSON", async () => {
      mockFetchOnce(200, {})                  // image upload first
      mockFetchOnce(200, { success: true })   // draft JSON second
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      await saveDraft("d-1", "Title", opts, [makeImageBlock("img1", file)], null)
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      const imageCall = fetchSpy.mock.calls[0]
      expect(imageCall[0]).toContain("/api/drafts/d-1/images/img1")
      expect(imageCall[1].method).toBe("PUT")
      const jsonCall = fetchSpy.mock.calls[1]
      expect(jsonCall[0]).toContain("/api/drafts/d-1")
      expect(jsonCall[1].method).toBe("PUT")
    })

    it("retries image upload on transient failure", async () => {
      mockFetchOnce(500, {})                  // first attempt fails
      mockFetchOnce(200, {})                  // retry succeeds
      mockFetchOnce(200, { success: true })   // draft JSON
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      await expect(
        saveDraft("d-1", "Title", opts, [makeImageBlock("img1", file)], null),
      ).resolves.toBeUndefined()
      expect(fetchSpy).toHaveBeenCalledTimes(3)
    })

    it("still saves draft when image upload fails after all retries", async () => {
      mockFetchOnce(500, {})                  // retry 1
      mockFetchOnce(500, {})                  // retry 2
      mockFetchOnce(500, {})                  // retry 3
      mockFetchOnce(200, { success: true })   // draft JSON saves
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      const block = makeImageBlock("img1", file)
      await expect(
        saveDraft("d-1", "Title", opts, [block], null),
      ).resolves.toBeUndefined()
      expect(fetchSpy).toHaveBeenCalledTimes(4)  // 3 retries + 1 JSON save
      const jsonCall = fetchSpy.mock.calls[3]
      const body = JSON.parse(jsonCall[1].body)
      const savedBlock = body.blocks.find((b: any) => b.id === "img1")
      expect(savedBlock._hasImage).toBe(false)
    })

    it("throws StorageError on failure", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(
        saveDraft("d-1", "T", opts, [makeBlock("b1")], null),
      ).rejects.toThrow(StorageError)
    })
  })

  describe("loadDraft", () => {
    it("returns null on 404", async () => {
      mockFetchOnce(404, { error: "Not found" })
      expect(await loadDraft("missing")).toBeNull()
    })

    it("returns parsed draft without image blocks", async () => {
      mockFetchOnce(200, {
        title: "My Draft",
        pdfOptions: opts,
        blocks: [{ id: "b1", type: "section", data: { heading: "H" } }],
        selectedId: "b1",
        updatedAt: 1000,
      })
      const result = await loadDraft("d-1")
      expect(result).not.toBeNull()
      expect(result!.title).toBe("My Draft")
      expect(result!.blocks).toHaveLength(1)
    })

    it("fetches images for image blocks", async () => {
      mockFetchOnce(200, {
        title: "Draft with images",
        pdfOptions: opts,
        blocks: [{ id: "img1", type: "image", data: { caption: "" }, _hasImage: true }],
        selectedId: null,
        updatedAt: 1000,
      })
      mockImageFetch()
      const result = await loadDraft("d-1")
      expect(result).not.toBeNull()
      expect(result!.blocks).toHaveLength(1)
      const imgBlock = result!.blocks[0]
      expect(imgBlock.type).toBe("image")
      expect((imgBlock.data as any).file).toBeInstanceOf(File)
      expect((imgBlock.data as any).preview).toBeTruthy()
    })

    it("throws StorageError on error", async () => {
      fetchSpy.mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: "Server error" }),
        blob: () => Promise.resolve(new Blob()),
        headers: new Map(),
      } as unknown as Response)
      await expect(loadDraft("d-1")).rejects.toThrow(StorageError)
    })

    it("retries image fetch on transient failure", async () => {
      mockFetchOnce(200, {
        title: "Retry images",
        pdfOptions: opts,
        blocks: [{ id: "img1", type: "image", data: { caption: "" }, _hasImage: true }],
        selectedId: null,
        updatedAt: 1000,
      })
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({}),
      } as unknown as Response)
      mockImageFetch()
      const result = await loadDraft("d-1")
      expect(result).not.toBeNull()
      const imgBlock = result!.blocks[0]
      expect(imgBlock.type).toBe("image")
      expect((imgBlock.data as any).file).toBeInstanceOf(File)
    })
  })

  describe("loadDraftMetas", () => {
    it("returns sorted draft list", async () => {
      mockFetchOnce(200, {
        drafts: [
          { id: "a", title: "A", updatedAt: 100, blockCount: 1 },
          { id: "b", title: "B", updatedAt: 200, blockCount: 2 },
        ],
      })
      const metas = await loadDraftMetas()
      expect(metas).toHaveLength(2)
      expect(metas[0].id).toBe("b")
    })

    it("returns empty array on error", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      expect(await loadDraftMetas()).toEqual([])
    })
  })

  describe("loadLatestDraft", () => {
    it("returns null when no drafts", async () => {
      mockFetchOnce(200, { drafts: [] })
      expect(await loadLatestDraft()).toBeNull()
    })

    it("loads the latest draft", async () => {
      mockFetchOnce(200, {
        drafts: [{ id: "latest", title: "Latest", updatedAt: 300, blockCount: 1 }],
      })
      mockFetchOnce(200, {
        title: "Latest",
        pdfOptions: opts,
        blocks: [{ id: "b1", type: "section", data: {} }],
        selectedId: null,
        updatedAt: 300,
      })
      const result = await loadLatestDraft()
      expect(result).not.toBeNull()
      expect(result!.id).toBe("latest")
    })
  })

  describe("deleteDraft", () => {
    it("sends DELETE request", async () => {
      mockFetchOnce(200, { success: true })
      await deleteDraft("d-1")
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/drafts/d-1")
      expect(req.method).toBe("DELETE")
    })

    it("throws StorageError on failure", async () => {
      mockFetchOnce(403, { error: "Forbidden" })
      await expect(deleteDraft("d-1")).rejects.toThrow(StorageError)
    })
  })

  describe("renameDraft", () => {
    it("loads draft then saves with new title", async () => {
      mockFetchOnce(200, {
        title: "Old Title",
        pdfOptions: opts,
        blocks: [{ id: "b1", type: "section", data: {} }],
        selectedId: "b1",
        updatedAt: 100,
      })
      mockFetchOnce(200, { success: true })
      await renameDraft("d-1", "New Title")
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      const putBody = JSON.parse(fetchSpy.mock.calls[1][1].body)
      expect(putBody.title).toBe("New Title")
    })
  })

  describe("duplicateDraft", () => {
    it("loads draft then saves with new ID", async () => {
      mockFetchOnce(200, {
        title: "Original",
        pdfOptions: opts,
        blocks: [{ id: "b1", type: "section", data: {} }],
        selectedId: "b1",
        updatedAt: 100,
      })
      mockFetchOnce(200, { success: true })
      const newId = await duplicateDraft("d-1")
      expect(newId).toBeTruthy()
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      const putBody = JSON.parse(fetchSpy.mock.calls[1][1].body)
      expect(putBody.title).toContain("(copy)")
    })
  })

  describe("saveVersionSnapshot", () => {
    it("sends POST request", async () => {
      mockFetchOnce(200, { success: true, id: "snap-1" })
      await saveVersionSnapshot("d-1", "Snapshot", [makeBlock("b1")], "b1", opts)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/drafts/d-1/snapshots")
      expect(req.method).toBe("POST")
    })

    it("throws StorageError on failure", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(
        saveVersionSnapshot("d-1", "S", [makeBlock("b1")], null, opts),
      ).rejects.toThrow(StorageError)
    })
  })

  describe("getVersionSnapshots", () => {
    it("returns sorted snapshots", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Old", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-1", timestamp: 200, title: "New", blockCount: 2, type: "manual_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const snaps = await getVersionSnapshots("d-1")
      expect(snaps).toHaveLength(2)
      expect(snaps[0].title).toBe("New")
    })

    it("returns empty array on error", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      expect(await getVersionSnapshots("d-1")).toEqual([])
    })
  })

  describe("deleteVersionSnapshot", () => {
    it("sends DELETE request when draftId is provided", async () => {
      mockFetchOnce(200, { success: true })
      await deleteVersionSnapshot("snap-1", "d-1")
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/drafts/d-1/snapshots")
      expect(req.method).toBe("DELETE")
    })

    it("does nothing when draftId is missing", async () => {
      await deleteVersionSnapshot("snap-1")
      expect(fetchSpy).not.toHaveBeenCalled()
    })
  })

  describe("getSnapshotChain", () => {
    it("builds chain from parent references", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-1", timestamp: 200, title: "Child", blockCount: 2, type: "auto_save", parentSnapshotId: "s1", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s3", draftId: "d-1", timestamp: 300, title: "Grandchild", blockCount: 3, type: "auto_save", parentSnapshotId: "s2", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain).toHaveLength(3)
      expect(chain[0].id).toBe("s1")
      expect(chain[2].id).toBe("s3")
    })

    it("handles multiple roots by picking earliest", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Older Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s3", draftId: "d-1", timestamp: 300, title: "Newer Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s4", draftId: "d-1", timestamp: 400, title: "Child of newer", blockCount: 2, type: "auto_save", parentSnapshotId: "s3", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain[0].id).toBe("s1")
      expect(chain).toHaveLength(1)
    })

    it("handles circular references without infinite loop", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-1", timestamp: 200, title: "Child", blockCount: 2, type: "auto_save", parentSnapshotId: "s3", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s3", draftId: "d-1", timestamp: 300, title: "Cycle", blockCount: 3, type: "auto_save", parentSnapshotId: "s2", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain.length).toBeLessThanOrEqual(3)
    })

    it("returns empty array for no snapshots", async () => {
      mockFetchOnce(200, { snapshots: [] })
      const chain = await getSnapshotChain("d-1")
      expect(chain).toHaveLength(0)
    })

    it("ignores branches that are not reachable from earliest root", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "b1", draftId: "d-1", timestamp: 150, title: "Branch A", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-1", timestamp: 200, title: "Child", blockCount: 2, type: "auto_save", parentSnapshotId: "s1", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain).toHaveLength(2)
      expect(chain[0].id).toBe("s1")
      expect(chain[1].id).toBe("s2")
    })
  })

  describe("restoreBlocksFromSnapshot", () => {
    it("fetches images and deserializes blocks", async () => {
      const snapshot: VersionSnapshot = {
        id: "snap-1",
        draftId: "d-1",
        timestamp: 100,
        title: "Snap",
        blockCount: 1,
        type: "auto_save",
        data: {
          blocks: [{ id: "img1", type: "image", data: { caption: "" }, _hasImage: true }],
          title: "Snap",
          selectedId: null,
          pdfOptions: opts,
        },
      }
      mockImageFetch()
      const blocks = await restoreBlocksFromSnapshot(snapshot)
      expect(blocks).toHaveLength(1)
      expect(blocks[0].type).toBe("image")
      expect((blocks[0].data as any).file).toBeInstanceOf(File)
    })
  })

  describe("revokeImageUrls", () => {
    it("revokes blob URLs on image blocks", () => {
      const revokeSpy = vi.fn()
      URL.revokeObjectURL = revokeSpy
      const blocks = [
        { id: "b1", type: "section", data: {} },
        { id: "b2", type: "image", data: { preview: "blob:http://test" } },
      ] as Block[]
      revokeImageUrls(blocks)
      expect(revokeSpy).toHaveBeenCalledWith("blob:http://test")
    })
  })

  describe("getMaxDrafts", () => {
    it("returns correct limits per plan", () => {
      expect(getMaxDrafts("anonymous")).toBe(5)
      expect(getMaxDrafts("free")).toBe(10)
      expect(getMaxDrafts("premium")).toBe(50)
      expect(getMaxDrafts()).toBe(5)
    })
  })

  describe("MAX_VERSIONS_PER_DRAFT", () => {
    it("is 100", () => {
      expect(MAX_VERSIONS_PER_DRAFT).toBe(100)
    })
  })

  describe("legacy error helpers", () => {
    it("isQuotaError always returns false", () => {
      expect(isQuotaError(new Error("any"))).toBe(false)
      expect(isQuotaError(null)).toBe(false)
    })

    it("isDataCloneError always returns false", () => {
      expect(isDataCloneError(new Error("any"))).toBe(false)
    })

    it("isBlobStorageError always returns false", () => {
      expect(isBlobStorageError(new Error("any"))).toBe(false)
    })
  })

  describe("StorageError", () => {
    it("has name StorageError", () => {
      const err = new StorageError("test")
      expect(err.name).toBe("StorageError")
      expect(err.message).toBe("test")
    })
  })

  describe("cacheChatSession / getCachedChatSession / deleteCachedChatSession", () => {
    it("are no-ops", async () => {
      await expect(cacheChatSession("s1", { entries: [], sessionName: "test", status: "idle" })).resolves.toBeUndefined()
      expect(await getCachedChatSession("s1")).toBeNull()
      await expect(deleteCachedChatSession("s1")).resolves.toBeUndefined()
    })
  })
})
