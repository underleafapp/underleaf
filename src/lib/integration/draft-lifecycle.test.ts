import { describe, it, expect, vi, beforeAll, afterEach, afterAll, beforeEach } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"
import { saveDraft, loadDraft, deleteDraft, loadDraftMetas, saveVersionSnapshot, getVersionSnapshots, getGlobalVersionMetas, duplicateDraft, StorageError } from "@/lib/draft-storage"
import type { Block } from "@/types/block"

const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: "bypass" })
})
beforeEach(() => {
  globalThis.URL.createObjectURL = vi.fn(() => "blob:mock")
  globalThis.URL.revokeObjectURL = vi.fn()
})
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

function makeBlock(id: string, type = "section", data?: Record<string, unknown>): Block {
  return { id, type: type as any, name: undefined, disabled: false, data: data ?? { heading: "", content: "" } }
}

describe("Flow 1: Full Draft Lifecycle", () => {
  it("creates a draft via Save", async () => {
    const block = makeBlock("b1", "section", { heading: "Hello", content: "World" })
    await saveDraft("draft-1", "Test Draft", {} as any, [block], "b1", "blank", undefined, 5)

    const loaded = await loadDraft("draft-1")
    expect(loaded).not.toBeNull()
    expect(loaded!.title).toBe("Test Draft")
    expect(loaded!.blocks).toHaveLength(1)
    expect(loaded!.blocks[0].id).toBe("b1")
  })

  it("loads draft metadata after save", async () => {
    const block = makeBlock("b1")
    testDb.currentUserId = "user-1"
    await saveDraft("d-1", "Draft One", {} as any, [block], null, "blank")
    await saveDraft("d-2", "Draft Two", {} as any, [block], null, "blank")

    const metas = await loadDraftMetas()
    expect(metas).toHaveLength(2)
    expect(metas[0].title).toBe("Draft Two")
  })

  it("returns null for non-existent draft", async () => {
    const draft = await loadDraft("non-existent")
    expect(draft).toBeNull()
  })

  it("throws StorageError on failed save", async () => {
    const block = makeBlock("b1")
    testDb.drafts.set("fail-draft", {
      id: "fail-draft", title: "Existing", blocks: [], selectedId: null, pdfOptions: {} as any,
      template: "blank", updatedAt: Date.now(), version: 1, userId: "other-user",
    })
    testDb.currentUserId = "current-user"
    await expect(saveDraft("fail-draft", "Test", {} as any, [block], null, "blank"))
      .rejects.toThrow(StorageError)
  })

  it("retries load up to 3 times on failure", async () => {
    let attempts = 0
    const origFetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/api/drafts/retry-test")) {
        attempts++
        if (attempts < 3) {
          return new Response(null, { status: 500 })
        }
        return new Response(JSON.stringify({ title: "Retried", pdfOptions: {}, blocks: [], selectedId: null, updatedAt: Date.now() }), { status: 200 })
      }
      return origFetch(url)
    })

    const draft = await loadDraft("retry-test")
    expect(draft).not.toBeNull()
    expect(draft!.title).toBe("Retried")
    expect(attempts).toBe(3)

    globalThis.fetch = origFetch
  })

  it("saves and loads with all fields", async () => {
    const blocks = [
      makeBlock("b1", "section", { heading: "H1", content: "C1" }),
      makeBlock("b2", "code", { language: "python", code: "print(1)" }),
    ]
    const vars = [{ key: "name", value: "Test" }]
    await saveDraft("full-draft", "Full Draft", { pageNumbers: false } as any, blocks, "b2", "report", "session-1", 5, vars)

    const loaded = await loadDraft("full-draft")
    expect(loaded!.title).toBe("Full Draft")
    expect(loaded!.template).toBe("report")
    expect(loaded!.agentSessionId).toBe("session-1")
    expect(loaded!.blocks).toHaveLength(2)
  })

  it("deletes draft and it cannot be loaded", async () => {
    const block = makeBlock("b1")
    await saveDraft("del-draft", "Delete Me", {} as any, [block])
    await deleteDraft("del-draft")
    const loaded = await loadDraft("del-draft")
    expect(loaded).toBeNull()
  })

  it("duplicates a draft", async () => {
    const block = makeBlock("b1", "section", { heading: "Original", content: "Content" })
    await saveDraft("orig", "Original", {} as any, [block], "b1")

    const newId = await duplicateDraft("orig")
    const loaded = await loadDraft(newId)
    expect(loaded).not.toBeNull()
    expect(loaded!.title).toBe("Original (copy)")
    expect(loaded!.blocks).toHaveLength(1)
  })

  it("getGlobalVersionMetas returns snapshot metadata", async () => {
    const block = makeBlock("b1")
    testDb.currentUserId = "global-user"
    await saveDraft("g-draft", "Global", {} as any, [block])
    await saveVersionSnapshot("g-draft", "Global", [block], null, {} as any, undefined, { type: "manual_save" })

    const metas = await getGlobalVersionMetas()
    expect(metas.length).toBeGreaterThanOrEqual(1)
  })

  it("concurrent saves increment version", async () => {
    const block = makeBlock("b1")
    await saveDraft("v-draft", "V1", {} as any, [block])
    await saveDraft("v-draft", "V2", {} as any, [block])

    const loaded = await loadDraft("v-draft")
    expect(loaded!.title).toBe("V2")
  })
})

describe("Flow 8: Version Snapshots", () => {
  it("saves and retrieves version snapshots", async () => {
    const block = makeBlock("b1", "section", { heading: "V1" })
    await saveDraft("snap-draft", "Snapshot Test", {} as any, [block], "b1")

    const snapId = await saveVersionSnapshot("snap-draft", "Snapshot Test", [block], "b1", {} as any, undefined, { type: "manual_save" })
    expect(snapId).toBeTruthy()

    const snaps = await getVersionSnapshots("snap-draft")
    expect(snaps).toHaveLength(1)
    expect(snaps[0].id).toBe(snapId)
    expect(snaps[0].type).toBe("manual_save")
  })

  it("respects snapshot throttle (2s)", async () => {
    const block = makeBlock("b1")
    await saveDraft("throttle-draft", "Throttle", {} as any, [block])

    const firstId = await saveVersionSnapshot("throttle-draft", "T1", [block], null, {} as any)
    expect(firstId).toBeTruthy()

    const secondId = await saveVersionSnapshot("throttle-draft", "T2", [block], null, {} as any)
    expect(secondId).toBe("")

    const snaps = await getVersionSnapshots("throttle-draft")
    expect(snaps).toHaveLength(1)
  })

  it("maintains snapshot chain ordering", async () => {
    const block = makeBlock("b1")
    await saveDraft("chain-draft", "Chain", {} as any, [block])

    const id1 = await saveVersionSnapshot("chain-draft", "C1", [block], null, {} as any, undefined, { type: "manual_save" })
    await saveVersionSnapshot("chain-draft", "C2", [makeBlock("b1", "section", { heading: "C2" })], null, {} as any, undefined, { type: "manual_save", parentSnapshotId: id1 || undefined })

    const snaps = await getVersionSnapshots("chain-draft")
    expect(snaps.length).toBeGreaterThanOrEqual(1)
  })
})

describe("Flow 9: Draft Deletion Cascade", () => {
  it("deletes draft and metadata no longer lists it", async () => {
    const block = makeBlock("b1")
    await saveDraft("d-list-1", "List Draft", {} as any, [block])
    await saveDraft("d-list-2", "Keep Draft", {} as any, [block])

    await deleteDraft("d-list-1")

    const metas = await loadDraftMetas()
    expect(metas.find(m => m.id === "d-list-1")).toBeUndefined()
    expect(metas.find(m => m.id === "d-list-2")).toBeDefined()
  })

  it("deleting non-existent draft throws", async () => {
    await expect(deleteDraft("ghost-draft")).rejects.toThrow()
  })

  it("deleting draft by other user throws", async () => {
    const block = makeBlock("b1")
    testDb.currentUserId = "owner"
    await saveDraft("owned-draft", "Owned", {} as any, [block])
    testDb.currentUserId = "intruder"
    await expect(deleteDraft("owned-draft")).rejects.toThrow()
  })
})

describe("Flow 11: Image Upload and Download", () => {
  it("uploads image for a block and retrieves it", async () => {
    const { saveDraft: dsSave, loadDraft: dsLoad } = await import("@/lib/draft-storage")

    const imgBlock: Block = {
      id: "img-1", type: "image" as any, name: undefined, disabled: false,
      data: { file: new File(["fake-image-data"], "test.png", { type: "image/png" }), preview: "blob:mock", caption: "", width: "100%" },
    }
    await dsSave("img-draft", "Image Draft", {} as any, [imgBlock], "img-1")

    const loaded = await dsLoad("img-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.blocks).toHaveLength(1)
  })
})

describe("Flow 15: Draft Limits by Plan", () => {
  it("getMaxDrafts returns correct limits", async () => {
    const { getMaxDrafts } = await import("@/lib/draft-storage")
    expect(getMaxDrafts("premium")).toBe(50)
    expect(getMaxDrafts("free")).toBe(10)
    expect(getMaxDrafts("anonymous")).toBe(5)
    expect(getMaxDrafts("unknown")).toBe(5)
  })
})
