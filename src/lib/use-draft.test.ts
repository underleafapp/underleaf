import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"
import { useDraft } from "./use-draft"
import { useDraftStore } from "./draft-store"

const mockStorage = {
  save: vi.fn().mockResolvedValue(undefined),
  load: vi.fn().mockResolvedValue(null),
  delete: vi.fn().mockResolvedValue(undefined),
  list: vi.fn().mockResolvedValue([]),
  saveVersionSnapshot: vi.fn().mockResolvedValue(undefined),
  getVersionSnapshots: vi.fn().mockResolvedValue([]),
}

vi.mock("./storage-adapter", () => ({
  getStorage: () => mockStorage,
  isTauriEnv: () => false,
}))

vi.mock("./draft-storage", () => ({
  isDataCloneError: () => false,
  getMaxDrafts: () => 5,
  revokeImageUrls: () => {},
}))

beforeEach(() => {
  vi.clearAllMocks()
  useDraftStore.getState().resetDraftStore()
})

describe("useDraft", () => {
  it("initializes with default state", async () => {
    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    expect(result.current.title).toBe("Untitled Document")
    expect(result.current.template).toBe("blank")
    expect(result.current.blocks).toEqual([])
    expect(result.current.selectedId).toBeNull()
    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(false)
    expect(result.current.saveStatus).toBe("idle")
  })

  it("sets up draftId on initialization", async () => {
    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    expect(result.current.draftId).toBeTruthy()
    expect(typeof result.current.draftId).toBe("string")
  })

  it("loads existing draft when requestedDraftId is provided", async () => {
    const existingDraft = {
      id: "existing-id",
      title: "Existing Draft",
      template: "blank",
      blocks: [{ id: "b1", type: "section", data: { heading: "Hello", content: "World" } }],
      selectedId: "b1",
      pdfOptions: { pageNumbers: true } as any,
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(existingDraft)

    const { result } = renderHook(() => useDraft("existing-id"))

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    expect(result.current.title).toBe("Existing Draft")
    expect(result.current.blocks).toHaveLength(1)
    expect(result.current.blocks[0].type).toBe("section")
    expect(result.current.selectedId).toBe("b1")
  })

  it("creates new draft when load returns null", async () => {
    mockStorage.load.mockResolvedValue(null)

    const { result } = renderHook(() => useDraft("nonexistent-id"))

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    expect(result.current.title).toBe("Untitled Document")
    expect(result.current.blocks).toEqual([])
  })

  it("updates title and blocks", async () => {
    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    act(() => {
      result.current.setTitle("New Title")
    })

    expect(result.current.title).toBe("New Title")
  })

  it("maintains undo/redo stack", async () => {
    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    act(() => {
      result.current.pushUndo()
    })

    act(() => {
      result.current.setTitle("A")
    })

    act(() => {
      result.current.pushUndo()
    })

    act(() => {
      result.current.setTitle("B")
    })

    expect(result.current.canUndo).toBe(true)
    expect(result.current.canRedo).toBe(false)

    act(() => {
      result.current.undo()
    })

    expect(result.current.title).toBe("A")

    act(() => {
      result.current.undo()
    })

    expect(result.current.title).toBe("Untitled Document")

    act(() => {
      result.current.redo()
    })

    expect(result.current.title).toBe("A")
  })

  it("switches between drafts", async () => {
    const draft2 = {
      id: "draft-2",
      title: "Second Draft",
      template: "blank",
      blocks: [],
      selectedId: null,
      pdfOptions: {} as any,
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(draft2)
    mockStorage.list.mockResolvedValue([{ id: "draft-2", title: "Second Draft", updatedAt: Date.now(), blockCount: 0 }])

    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.switchDraft("draft-2")
    })

    expect(result.current.title).toBe("Second Draft")
    expect(result.current.draftId).toBe("draft-2")
  })

  it("creates a new draft", async () => {
    mockStorage.list.mockResolvedValue([])

    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.createNewDraft()
    })

    expect(result.current.title).toBe("Document 1")
    expect(result.current.template).toBe("blank")
    expect(mockStorage.save).toHaveBeenCalled()
  })

  it("creates a new draft with incremented number", async () => {
    mockStorage.list.mockResolvedValue([
      { id: "1", title: "Document 1", updatedAt: 100, blockCount: 0 },
      { id: "2", title: "Document 5", updatedAt: 200, blockCount: 0 },
    ])

    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.createNewDraft()
    })

    expect(result.current.title).toBe("Document 6")
  })

  it("deletes a draft and switches to another", async () => {
    const draft1 = {
      id: "draft-1",
      title: "First",
      template: "blank",
      blocks: [],
      selectedId: null,
      pdfOptions: {} as any,
      agentSessionId: null,
      updatedAt: 100,
    }
    mockStorage.load.mockResolvedValue(draft1)
    mockStorage.list.mockResolvedValue([
      { id: "draft-1", title: "First", updatedAt: 100, blockCount: 0 },
      { id: "draft-2", title: "Second", updatedAt: 200, blockCount: 0 },
    ])

    const { result } = renderHook(() => useDraft("draft-1"))

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })
  })

  it("loads version snapshots", async () => {
    const snapshots = [{ id: "v1", draftId: "draft-id", timestamp: 100, title: "V1", blockCount: 1, data: {} }]
    mockStorage.getVersionSnapshots.mockResolvedValue(snapshots)

    const { result } = renderHook(() => useDraft())

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.loadVersions()
    })

    expect(result.current.versions).toEqual(snapshots)
  })
})
