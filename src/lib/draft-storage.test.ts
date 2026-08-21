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
  getMaxDrafts,
  MAX_VERSIONS_PER_DRAFT,
  StorageError,
  SAVE_DRAFT_TIMEOUT_MS,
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
      mockFetchOnce(200, { url: "/api/uploads/img1", contentType: "image/png", key: "drafts/uid/d-1/images/img1" })  // image upload first
      mockFetchOnce(200, { success: true })                       // draft JSON second
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      await saveDraft("d-1", "Title", opts, [makeImageBlock("img1", file)], null)
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      const imageCall = fetchSpy.mock.calls[0]
      expect(imageCall[0]).toContain("/api/uploads/img1")
      expect(imageCall[1].method).toBe("PUT")
      const jsonCall = fetchSpy.mock.calls[1]
      expect(jsonCall[0]).toContain("/api/drafts/d-1")
      expect(jsonCall[1].method).toBe("PUT")
    })

    it("throws StorageError when all image uploads fail after retries", async () => {
      mockFetchOnce(500, {})                  // image upload fails (attempt 1)
      mockFetchOnce(500, {})                  // image upload fails (attempt 2)
      mockFetchOnce(500, {})                  // image upload fails (attempt 3)
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      const block = makeImageBlock("img1", file)
      await expect(
        saveDraft("d-1", "Title", opts, [block], null),
      ).rejects.toThrow(StorageError)
      // block keeps its file reference for retry on next save
      expect((block.data as any).file).toBe(file)
      expect((block.data as any).imageUrl).toBeUndefined()
    })

    it("retries image upload and succeeds on retry", async () => {
      mockFetchOnce(500, {})                  // image upload fails (attempt 1)
      mockFetchOnce(200, { url: "/api/uploads/img1", contentType: "image/png", key: "drafts/uid/d-1/images/img1" })  // succeeds on retry
      mockFetchOnce(200, { success: true })   // draft JSON
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      const block = makeImageBlock("img1", file)
      await saveDraft("d-1", "Title", opts, [block], null)
      expect(fetchSpy).toHaveBeenCalledTimes(3)  // 2 upload attempts + 1 JSON save
      const body = JSON.parse(fetchSpy.mock.calls[2][1].body)
      expect(body.blocks[0].data.imageUrl).toBe("/api/uploads/img1")
    })

    it("sets imageUrl on block data after successful upload", async () => {
      mockFetchOnce(200, { url: "/api/drafts/d-1/images/img1" })  // image upload
      mockFetchOnce(200, { success: true })                       // draft JSON
      const file = new File(["img-data"], "photo.png", { type: "image/png" })
      const block = makeImageBlock("img1", file)
      await saveDraft("d-1", "Title", opts, [block], null)
      const body = JSON.parse(fetchSpy.mock.calls[1][1].body)
      expect(body.blocks[0].data.imageUrl).toBe("/api/drafts/d-1/images/img1")
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    })

    it("throws StorageError on failure", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(
        saveDraft("d-1", "T", opts, [makeBlock("b1")], null),
      ).rejects.toThrow(StorageError)
    })

    it("caps image upload concurrency", async () => {
      const resolvers: Array<() => void> = []
      let active = 0
      let maxActive = 0
      fetchSpy.mockImplementation(async (url: string) => {
        // Ignore unrelated fetches (e.g. the client logger's debounced
        // /api/log beacon from an earlier test) — only uploads and the
        // final PUT participate in the concurrency measurement.
        if (!/\/api\/(uploads|drafts)\//.test(url)) {
          return { ok: true, status: 200, json: () => Promise.resolve({}), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
        }
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise<void>((resolve) => { resolvers.push(resolve) })
        active--
        return { ok: true, status: 200, json: () => Promise.resolve({ url: `u/${url}`, contentType: "image/png", key: String(url) }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
      })
      const blocks = Array.from({ length: 4 }, (_, i) =>
        makeImageBlock(`img${i}`, new File(["data"], `f${i}.png`, { type: "image/png" })))
      const promise = saveDraft("d-cap", "Cap", opts, blocks, null)

      // Let the pool start its first batch before draining, so the drain
      // loop can never exit before any upload has begun.
      await vi.waitFor(() => {
        expect(resolvers.length).toBeGreaterThan(0)
      })

      // Drain every pending request until the pool has completed all 4
      // uploads plus the final PUT. The pool would never exceed 3 slots;
      // the unbounded allSettled path would hit 4.
      while (true) {
        resolvers.splice(0).forEach((resolve) => resolve())
        if (active === 0 && resolvers.length === 0) break
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      await promise
      expect(maxActive).toBeLessThanOrEqual(3)
      const relevantCalls = fetchSpy.mock.calls.filter(([url]) => /\/api\/(uploads|drafts)\//.test(String(url)))
      expect(relevantCalls).toHaveLength(5) // 4 uploads + 1 PUT
    })

    it("passes an abort timeout to the draft PUT", async () => {
      // Make the feature probe deterministic: undici's Request (used in
      // Node/msdom test envs) rejects cross-realm AbortSignals, which would
      // silently disable the timeout signal. A browser-like Request accepts.
      const originalRequest = globalThis.Request
      globalThis.Request = class { constructor(_url: string, _init?: RequestInit) {} } as typeof Request
      try {
        const timeoutSpy = vi.spyOn(AbortSignal, "timeout")
        mockFetchOnce(200, { success: true })
        await saveDraft("d-1", "T", opts, [makeBlock("b1")], null)
        expect(timeoutSpy).toHaveBeenCalledWith(SAVE_DRAFT_TIMEOUT_MS)
        const [, req] = fetchSpy.mock.calls[0]
        expect(req.signal).toBeDefined()
        timeoutSpy.mockRestore()
      } finally {
        globalThis.Request = originalRequest
      }
    })

    it("throws StorageError with a readable message on network error", async () => {
      fetchSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"))
      await expect(
        saveDraft("d-1", "T", opts, [makeBlock("b1")], null),
      ).rejects.toThrow("Failed to save draft: network error")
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

    it("deserializes image blocks without fetching", async () => {
      mockFetchOnce(200, {
        title: "Draft with images",
        pdfOptions: opts,
        blocks: [{ id: "img1", type: "image", data: { caption: "", imageUrl: "/api/drafts/d-1/images/img1" } }],
        selectedId: null,
        updatedAt: 1000,
      })
      const result = await loadDraft("d-1")
      expect(result).not.toBeNull()
      expect(result!.blocks).toHaveLength(1)
      const imgBlock = result!.blocks[0]
      expect(imgBlock.type).toBe("image")
      expect((imgBlock.data as any).file).toBeNull()
      expect((imgBlock.data as any).preview).toBe("")
      expect((imgBlock.data as any).imageUrl).toBe("/api/drafts/d-1/images/img1")
    })

    it("throws StorageError on error", async () => {
      vi.useFakeTimers()
      fetchSpy.mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ error: "Server error" }),
        blob: () => Promise.resolve(new Blob()),
        headers: new Map(),
      } as unknown as Response)
      const promise = loadDraft("d-1")
      promise.catch(() => {})
      await vi.advanceTimersByTimeAsync(5000)
      await expect(promise).rejects.toThrow(StorageError)
      vi.useRealTimers()
    })

    it("loads draft without image fetching", async () => {
      mockFetchOnce(200, {
        title: "Retry images",
        pdfOptions: opts,
        blocks: [{ id: "img1", type: "image", data: { caption: "", imageUrl: "/api/drafts/d-1/images/img1" } }],
        selectedId: null,
        updatedAt: 1000,
      })
      const result = await loadDraft("d-1")
      expect(result).not.toBeNull()
      const imgBlock = result!.blocks[0]
      expect(imgBlock.type).toBe("image")
      expect((imgBlock.data as any).file).toBeNull()
      expect((imgBlock.data as any).imageUrl).toBe("/api/drafts/d-1/images/img1")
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

    it("is non-fatal when the server rejects the snapshot", async () => {
      mockFetchOnce(500, { error: "Server error" })
      const result = await saveVersionSnapshot("d-1", "S", [makeBlock("b1")], null, opts)
      expect(result).toBe("")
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
    it("deserializes blocks without fetching images", async () => {
      const snapshot: VersionSnapshot = {
        id: "snap-1",
        draftId: "d-1",
        timestamp: 100,
        title: "Snap",
        blockCount: 1,
        type: "auto_save",
        data: {
          blocks: [{ id: "img1", type: "image", data: { caption: "", imageUrl: "/api/drafts/d-1/images/img1" } }],
          title: "Snap",
          selectedId: null,
          pdfOptions: opts,
        },
      }
      const blocks = await restoreBlocksFromSnapshot(snapshot)
      expect(blocks).toHaveLength(1)
      expect(blocks[0].type).toBe("image")
      expect((blocks[0].data as any).file).toBeNull()
      expect((blocks[0].data as any).imageUrl).toBe("/api/drafts/d-1/images/img1")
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

  describe("StorageError", () => {
    it("has name StorageError", () => {
      const err = new StorageError("test")
      expect(err.name).toBe("StorageError")
      expect(err.message).toBe("test")
    })
  })

  describe("cacheChatSession / getCachedChatSession / deleteCachedChatSession", () => {
    it("store, fetch, and remove sessions in the in-memory cache", async () => {
      const session = { sessionId: "s1", messages: [], blocks: [], title: "test", pdfOptions: opts, updatedAt: 0 }
      await expect(cacheChatSession(session)).resolves.toBeUndefined()
      expect(await getCachedChatSession("s1")).toEqual(session)
      await expect(deleteCachedChatSession("s1")).resolves.toBeUndefined()
      expect(await getCachedChatSession("s1")).toBeNull()
    })
  })

  describe("serializeBlocksForSave", () => {
    it("strips file and preview from image blocks", async () => {
      mockFetchOnce(200, { url: "/api/uploads/img1", contentType: "image/png", key: "key" })
      mockFetchOnce(200, { success: true })
      const file = new File(["data"], "test.png", { type: "image/png" })
      const block = makeImageBlock("img1", file)
      await saveDraft("d-ser", "Test", opts, [block], null)
      const body = JSON.parse(fetchSpy.mock.calls[1][1].body)
      expect(body.blocks[0].data.file).toBeUndefined()
      expect(body.blocks[0].data.preview).toBeUndefined()
    })

    it("preserves non-image block data", async () => {
      mockFetchOnce(200, { success: true })
      const block = makeBlock("b1", "code")
      ;(block.data as any).language = "python"
      ;(block.data as any).code = "print(1)"
      await saveDraft("d-ser2", "Test", opts, [block], null)
      const body = JSON.parse(fetchSpy.mock.calls[0][1].body)
      expect(body.blocks[0].data.language).toBe("python")
      expect(body.blocks[0].data.code).toBe("print(1)")
    })
  })

  describe("saveDraft concurrent save edge cases", () => {
    it("handles concurrent saves with latest winning", async () => {
      mockFetchOnce(200, { success: true })
      mockFetchOnce(200, { success: true })
      await Promise.all([
        saveDraft("d-con", "First", opts, [makeBlock("b1")], null),
        saveDraft("d-con", "Second", opts, [makeBlock("b2")], null),
      ])
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    })

    it("partial image upload success still proceeds", async () => {
      vi.useFakeTimers()
      const failKey = "img-fail"
      let failCalls = 0
      let okCalls = 0
      fetchSpy.mockImplementation(async (url: string, _req?: any) => {
        if (url.includes(failKey)) {
          failCalls++
          return { ok: false, status: 500, json: () => Promise.resolve({ error: "fail" }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
        }
        if (url.includes("img-ok")) {
          okCalls++
          if (okCalls <= 2) {
            return { ok: false, status: 500, json: () => Promise.resolve({ error: "retry" }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
          }
          return { ok: true, status: 200, json: () => Promise.resolve({ url: "/api/uploads/img2", contentType: "image/png", key: "key" }), blob: () => Promise.resolve(new Blob(["img"])), headers: new Map() } as unknown as Response
        }
        // final PUT to save draft JSON
        return { ok: true, status: 200, json: () => Promise.resolve({ success: true }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
      })
      const file1 = new File(["data"], "fail.png", { type: "image/png" })
      const file2 = new File(["data"], "ok.png", { type: "image/png" })
      const blocks = [
        makeImageBlock("img-fail", file1),
        makeImageBlock("img-ok", file2),
      ]
      const promise = saveDraft("d-partial", "Partial", opts, blocks, null)
      await vi.advanceTimersByTimeAsync(10000)
      await promise
      expect(failCalls).toBe(3)
      expect(okCalls).toBe(3)
      const lastCall = fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1]
      const body = JSON.parse(lastCall[1].body)
      const okBlock = body.blocks.find((b: any) => b.id === "img-ok")
      expect(okBlock.data.imageUrl).toBe("/api/uploads/img2")
      vi.useRealTimers()
    })
  })

  describe("loadDraft edge cases", () => {
    it("retries on 500 error up to 5 times", async () => {
      vi.useFakeTimers()
      let callCount = 0
      fetchSpy.mockImplementation(async () => {
        callCount++
        if (callCount < 5) {
          return { ok: false, status: 500, json: () => Promise.resolve({ error: "Server error" }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
        }
        return { ok: true, status: 200, json: () => Promise.resolve({ title: "After retries", pdfOptions: opts, blocks: [{ id: "b1", type: "section", data: {} }], selectedId: null, updatedAt: Date.now() }), blob: () => Promise.resolve(new Blob()), headers: new Map() } as unknown as Response
      })
      const promise = loadDraft("retry-draft")
      await vi.advanceTimersByTimeAsync(5000)
      const result = await promise
      expect(result).not.toBeNull()
      expect(result!.title).toBe("After retries")
      expect(callCount).toBe(5)
      vi.useRealTimers()
    })

    it("throws after exhausting retries", async () => {
      vi.useFakeTimers()
      fetchSpy.mockImplementation(async () => ({
        ok: false, status: 500, json: () => Promise.resolve({ error: "Persistent error" }),
        blob: () => Promise.resolve(new Blob()), headers: new Map(),
      } as unknown as Response))
      const promise = loadDraft("fail-draft")
      promise.catch(() => {})
      await vi.advanceTimersByTimeAsync(5000)
      await expect(promise).rejects.toThrow(StorageError)
      vi.useRealTimers()
    })

    it("returns null for network error after retries", async () => {
      vi.useFakeTimers()
      fetchSpy.mockImplementation(async () => { throw new TypeError("Network down") })
      const promise = loadDraft("net-fail")
      promise.catch(() => {})
      await vi.advanceTimersByTimeAsync(5000)
      await expect(promise).rejects.toThrow()
      vi.useRealTimers()
    })
  })

  describe("snapshotThrottleMap", () => {
    beforeEach(() => {
      snapshotThrottleMap.clear()
    })

    it("allows snapshot after throttle period", async () => {
      vi.useFakeTimers()
      mockFetchOnce(200, { success: true, id: "s1" })
      const firstId = await saveVersionSnapshot("d-thr", "T1", [makeBlock("b1")], null, opts)
      expect(firstId).toBeTruthy()
      await vi.advanceTimersByTimeAsync(3000)
      mockFetchOnce(200, { success: true, id: "s2" })
      const secondId = await saveVersionSnapshot("d-thr", "T2", [makeBlock("b1")], null, opts)
      expect(secondId).toBeTruthy()
      vi.useRealTimers()
    })

    it("allows snapshots for different drafts independently", async () => {
      mockFetchOnce(200, { success: true, id: "sa" })
      mockFetchOnce(200, { success: true, id: "sb" })
      const idA = await saveVersionSnapshot("d-a", "A", [makeBlock("b1")], null, opts)
      const idB = await saveVersionSnapshot("d-b", "B", [makeBlock("b1")], null, opts)
      expect(idA).toBeTruthy()
      expect(idB).toBeTruthy()
    })
  })

  describe("getSnapshotChain edge cases", () => {
    it("handles single snapshot", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Only", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain).toHaveLength(1)
      expect(chain[0].id).toBe("s1")
    })

    it("handles chain where parent points to non-existent", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Root", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-1", timestamp: 200, title: "Child", blockCount: 1, type: "auto_save", parentSnapshotId: "ghost", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const chain = await getSnapshotChain("d-1")
      expect(chain).toHaveLength(1)
      expect(chain[0].id).toBe("s1")
    })
  })

  describe("setCloudVersion", () => {
    it("sends PUT request with version", async () => {
      mockFetchOnce(200, { success: true })
      const { setCloudVersion } = await import("./draft-storage")
      await setCloudVersion("d-1", 5)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/drafts/d-1/version")
      expect(req.method).toBe("PUT")
      const body = JSON.parse(req.body)
      expect(body.version).toBe(5)
    })

    it("does not throw on network error", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      const { setCloudVersion } = await import("./draft-storage")
      await expect(setCloudVersion("d-1", 5)).resolves.toBeUndefined()
    })
  })

  describe("loadDraftMetas edge cases", () => {
    it("returns empty array when server returns 500", async () => {
      mockFetchOnce(500, { error: "Server error" })
      expect(await loadDraftMetas()).toEqual([])
    })

    it("returns empty array on invalid JSON", async () => {
      fetchSpy.mockResolvedValueOnce({
        ok: true, status: 200, json: () => Promise.reject(new Error("Invalid JSON")),
        blob: () => Promise.resolve(new Blob()), headers: new Map(),
      } as unknown as Response)
      expect(await loadDraftMetas()).toEqual([])
    })
  })

  describe("renameDraft edge cases", () => {
    it("throws StorageError when draft not found", async () => {
      mockFetchOnce(404, { error: "Not found" })
      await expect(renameDraft("ghost", "New Name")).rejects.toThrow(StorageError)
    })
  })

  describe("duplicateDraft edge cases", () => {
    it("throws StorageError when source draft not found", async () => {
      mockFetchOnce(404, { error: "Not found" })
      await expect(duplicateDraft("ghost")).rejects.toThrow(StorageError)
    })
  })

  describe("saveVersionSnapshot error paths", () => {
    it("returns empty string on non-StorageError (network failure)", async () => {
      fetchSpy.mockRejectedValueOnce(new TypeError("Network failure"))
      const id = await saveVersionSnapshot("d-err", "T", [makeBlock("b1")], null, opts)
      expect(id).toBe("")
    })

    it("returns empty string when throttled", async () => {
      mockFetchOnce(200, { success: true, id: "s1" })
      const first = await saveVersionSnapshot("d-throttle", "T1", [makeBlock("b1")], null, opts)
      expect(first).toBeTruthy()
      const second = await saveVersionSnapshot("d-throttle", "T2", [makeBlock("b1")], null, opts)
      expect(second).toBe("")
    })

    it("is non-fatal when the server rejects the snapshot", async () => {
      mockFetchOnce(500, { error: "Server snapshot error" })
      const result = await saveVersionSnapshot("d-serr", "T", [makeBlock("b1")], null, opts)
      expect(result).toBe("")
    })
  })

  describe("getVersionSnapshots/filtering", () => {
    it("filters by draftId client-side", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-a", timestamp: 100, title: "A", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
          { id: "s2", draftId: "d-b", timestamp: 200, title: "B", blockCount: 1, type: "auto_save", data: { blocks: [], title: "", selectedId: null, pdfOptions: opts } },
        ],
      })
      const snaps = await getVersionSnapshots("d-a")
      expect(snaps).toHaveLength(1)
      expect(snaps[0].id).toBe("s1")
    })

    it("returns empty array on error for getVersionSnapshots", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      expect(await getVersionSnapshots("d-1")).toEqual([])
    })
  })

  describe("deleteVersionSnapshot edge cases", () => {
    it("handles 404 response gracefully", async () => {
      mockFetchOnce(404, { error: "Not found" })
      await expect(deleteVersionSnapshot("snap-1", "d-1")).resolves.toBeUndefined()
    })

    it("handles network error gracefully", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      await expect(deleteVersionSnapshot("snap-1", "d-1")).resolves.toBeUndefined()
    })
  })

  describe("getGlobalVersionMetas", () => {
    it("returns snapshot metadata", async () => {
      mockFetchOnce(200, {
        snapshots: [
          { id: "s1", draftId: "d-1", timestamp: 100, title: "Snap", blockCount: 1, type: "manual_save" },
        ],
      })
      const { getGlobalVersionMetas } = await import("./draft-storage")
      const metas = await getGlobalVersionMetas()
      expect(metas).toHaveLength(1)
      expect(metas[0].title).toBe("Snap")
    })

    it("returns empty array on error", async () => {
      fetchSpy.mockRejectedValueOnce(new Error("Network error"))
      const { getGlobalVersionMetas } = await import("./draft-storage")
      expect(await getGlobalVersionMetas()).toEqual([])
    })
  })

  describe("onStorageError callback", () => {
    it("is initially null", async () => {
      const mod = await import("./draft-storage")
      expect(mod.onStorageError).toBeNull()
    })
  })
})
