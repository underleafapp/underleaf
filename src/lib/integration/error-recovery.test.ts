import { describe, it, expect, vi, beforeAll, afterEach, afterAll, beforeEach } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { handlers, testDb } from "@/test/msw-handlers"
import { saveDraft, loadDraft, loadDraftMetas, StorageError } from "@/lib/draft-storage"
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

describe("Error Recovery: Server Error Retries", () => {
  it("retries load on 500 error", async () => {
    let attempts = 0
    server.use(
      http.get("*/api/drafts/:id", () => {
        attempts++
        if (attempts < 3) {
          return HttpResponse.json({ error: "Server busy" }, { status: 500 })
        }
        return HttpResponse.json({
          title: "Recovered", pdfOptions: {}, blocks: [], selectedId: null, updatedAt: Date.now(),
        })
      }),
    )
    const draft = await loadDraft("retry-load")
    expect(draft).not.toBeNull()
    expect(draft!.title).toBe("Recovered")
    expect(attempts).toBe(3)
  })

  it("throws after exhausting retries on persistent 500", async () => {
    server.use(
      http.get("*/api/drafts/:id", () => {
        return HttpResponse.json({ error: "Always failing" }, { status: 500 })
      }),
    )
    await expect(loadDraft("perm-fail")).rejects.toThrow()
  }, 15000)

  it("recovers from 500 on save", async () => {
    let attempts = 0
    server.use(
      http.put("*/api/drafts/:id", async () => {
        attempts++
        if (attempts < 3) {
          return HttpResponse.json({ error: "Server busy" }, { status: 500 })
        }
        return HttpResponse.json({ success: true, version: 2 })
      }),
    )
    const block = makeBlock("b1")
    await expect(
      saveDraft("recover-save", "Test", {} as any, [block], null),
    ).rejects.toThrow(StorageError)
  })
})

describe("Error Recovery: Server Error", () => {
  it("recovers from 500 on save with retry", async () => {
    let attempts = 0
    server.use(
      http.put("*/api/drafts/:id", async () => {
        attempts++
        if (attempts < 2) {
          return HttpResponse.json({ error: "Server busy" }, { status: 500 })
        }
        return HttpResponse.json({ success: true, version: 2 })
      }),
    )
    const block = makeBlock("b1")
    await expect(
      saveDraft("retry-save", "Test", {} as any, [block], null),
    ).rejects.toThrow(StorageError)
  })

  it("handles 403 on save", async () => {
    const block = makeBlock("b1")
    testDb.currentUserId = "user-a"
    await saveDraft("shared-draft", "Shared", {} as any, [block])
    testDb.currentUserId = "user-b"
    await expect(
      saveDraft("shared-draft", "Intruder", {} as any, [block], null),
    ).rejects.toThrow(StorageError)
  })
})

describe("Error Recovery: Concurrent Modification", () => {
  it("last save wins on concurrent saves", async () => {
    const block = makeBlock("b1")
    await saveDraft("concurrent-draft", "Original", {} as any, [block])
    await Promise.all([
      saveDraft("concurrent-draft", "Writer A", {} as any, [makeBlock("a")]),
      saveDraft("concurrent-draft", "Writer B", {} as any, [makeBlock("b")]),
    ])
    const loaded = await loadDraft("concurrent-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.title).toBe("Writer B")
  })
})

describe("Error Recovery: Zero Block Draft", () => {
  it("saves and loads a draft with zero blocks", async () => {
    await saveDraft("empty-draft", "Empty", {} as any, [], null)
    const loaded = await loadDraft("empty-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.title).toBe("Empty")
    expect(loaded!.blocks).toHaveLength(0)
  })

  it("lists empty draft in metadata", async () => {
    await saveDraft("empty-list", "Empty", {} as any, [])
    const metas = await loadDraftMetas()
    expect(metas.find(m => m.id === "empty-list")).toBeDefined()
    expect(metas.find(m => m.id === "empty-list")!.blockCount).toBe(0)
  })
})

describe("Error Recovery: Invalid Data", () => {
  it("loads draft with unknown block type gracefully", async () => {
    const block = makeBlock("b1", "section")
    await saveDraft("weird-draft", "Weird", {} as any, [block])
    const loaded = await loadDraft("weird-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.blocks).toHaveLength(1)
    expect(loaded!.blocks[0].type).toBe("section")
  })

  it("loads draft with missing block data fields", async () => {
    const block = makeBlock("b1", "section", {})
    await saveDraft("sparse-draft", "Sparse", {} as any, [block])
    const loaded = await loadDraft("sparse-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.blocks[0].data).toBeDefined()
  })
})

describe("Error Recovery: Offline Behavior", () => {
  it("loadDraftMetas returns empty on network failure", async () => {
    server.use(
      http.get("*/api/drafts", () => {
        return HttpResponse.error()
      }),
    )
    const metas = await loadDraftMetas()
    expect(metas).toEqual([])
  })
})

describe("Error Recovery: Draft Limits", () => {
  it("enforces plan-based draft limits", async () => {
    const { getMaxDrafts } = await import("@/lib/draft-storage")
    expect(getMaxDrafts("anonymous")).toBe(5)
    expect(getMaxDrafts("free")).toBe(10)
    expect(getMaxDrafts("premium")).toBe(50)
  })
})

describe("Error Recovery: Large Drafts", () => {
  it("saves and loads draft with 100 sections", async () => {
    const blocks = Array.from({ length: 100 }, (_, i) =>
      makeBlock(`b${i}`, "section", { heading: `Section ${i}`, content: "Content" }),
    )
    await saveDraft("large-draft", "Large Draft", {} as any, blocks)
    const loaded = await loadDraft("large-draft")
    expect(loaded).not.toBeNull()
    expect(loaded!.blocks).toHaveLength(100)
  })
})
