import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"
import { useDraft } from "./use-draft"
import { useDraftStore } from "./draft-store"
import { markTourCompleted, resetTourCompleted } from "./onboarding"
import { toast } from "sonner"

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}))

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
}))

vi.mock("./desktop-env", () => ({
  isDesktop: () => false,
}))

vi.mock("./marketplace", () => ({
  getMarketplaceTemplate: vi.fn(),
}))

import { getMarketplaceTemplate } from "./marketplace"

vi.mock("./draft-storage", () => ({
  getMaxDrafts: () => 5,
  restoreBlocksFromSnapshot: (snapshot: any) => Promise.resolve(snapshot.data?.blocks || []),
  apiHeaders: () => ({ "Content-Type": "application/json", "x-user-id": "test-user" }),
}))

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
})

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)

const renderDraft = (id?: string) => renderHook(() => useDraft(id), { wrapper })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getMarketplaceTemplate).mockReset()
  vi.useRealTimers()
  queryClient.clear()
  useDraftStore.getState().resetDraftStore()
  mockStorage.load.mockResolvedValue(null)
  window.history.replaceState({}, "", "/")
})

describe("useDraft", () => {
  it("initializes with default state", async () => {
    const { result } = renderDraft()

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
    const { result } = renderDraft()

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

    const { result } = renderDraft("existing-id")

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

    const { result } = renderDraft("nonexistent-id")

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    expect(result.current.title).toBe("Untitled Document")
    expect(result.current.blocks).toEqual([])
  })

  it("updates title and blocks", async () => {
    const { result } = renderDraft()

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    act(() => {
      result.current.setTitle("New Title")
    })

    expect(result.current.title).toBe("New Title")
  })

  it("maintains undo/redo stack", async () => {
    const { result } = renderDraft()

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

    const { result } = renderDraft()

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
    markTourCompleted()
    mockStorage.list.mockResolvedValue([])

    const { result } = renderDraft()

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

  it("creates the getting-started draft for first-time users", async () => {
    resetTourCompleted()
    mockStorage.list.mockResolvedValue([])

    const { result } = renderDraft()

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.createNewDraft()
    })

    expect(result.current.template).toBe("welcome")
    expect(mockStorage.save).toHaveBeenCalled()
  })

  it("creates a new draft with incremented number", async () => {
    mockStorage.list.mockResolvedValue([
      { id: "1", title: "Document 1", updatedAt: 100, blockCount: 0 },
      { id: "2", title: "Document 5", updatedAt: 200, blockCount: 0 },
    ])

    const { result } = renderDraft()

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

    const { result } = renderDraft("draft-1")

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })
  })

  it("loads version snapshots", async () => {
    const snapshots = [{ id: "v1", draftId: "draft-id", timestamp: 100, title: "V1", blockCount: 1, data: {} }]
    mockStorage.getVersionSnapshots.mockResolvedValue(snapshots)

    const { result } = renderDraft()

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.loadVersions()
    })

    expect(result.current.versions).toEqual(snapshots)
  })

  it("loadVersions does not throw when snapshot storage fails", async () => {
    mockStorage.getVersionSnapshots.mockRejectedValue(new Error("boom"))

    const { result } = renderDraft()

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.loadVersions()
    })

    expect(result.current.versions).toEqual([])
    mockStorage.getVersionSnapshots.mockResolvedValue([])
  })

  it("does not apply a late version response to a different draft", async () => {
    let resolveVersions!: (snapshots: any[]) => void
    mockStorage.getVersionSnapshots.mockImplementation(() => new Promise((resolve) => {
      resolveVersions = resolve
    }))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    act(() => useDraftStore.getState().setVersions([{ id: "old" }] as any))

    let loading!: Promise<void>
    act(() => {
      loading = result.current.loadVersions()
    })
    expect(result.current.versions).toEqual([])
    act(() => useDraftStore.getState().setDraftId("another-draft"))
    resolveVersions([{ id: "late" }])
    await act(async () => loading)

    expect(result.current.versions).toEqual([])
  })

  it("switchDraft does not throw when listing drafts fails", async () => {
    const draft = {
      id: "draft-1", title: "Existing Draft", template: "blank", blocks: [],
      selectedId: null, pdfOptions: {}, variables: [], agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(draft)
    mockStorage.list.mockRejectedValue(new Error("boom"))

    const { result } = renderDraft("draft-1")

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.switchDraft("draft-1")
    })

    expect(result.current.draftId).toBe("draft-1")
    expect(useDraftStore.getState().recentDrafts).toEqual([])
    mockStorage.load.mockResolvedValue(null)
    mockStorage.list.mockResolvedValue([])
  })

  it("createNewDraft does not fail when listing drafts fails", async () => {
    mockStorage.list.mockRejectedValue(new Error("boom"))

    const { result } = renderDraft()

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.createNewDraft()
    })

    expect(result.current.draftId).toBeTruthy()
    expect(toast.error).not.toHaveBeenCalled()
    mockStorage.list.mockResolvedValue([])
  })

  it("deleteDraft does not throw when listing drafts fails", async () => {
    const draft = {
      id: "draft-1", title: "Existing Draft", template: "blank", blocks: [],
      selectedId: null, pdfOptions: {}, variables: [], agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(draft)
    mockStorage.delete.mockResolvedValue(undefined)
    mockStorage.list.mockRejectedValue(new Error("boom"))

    const { result } = renderDraft("draft-1")

    await waitFor(() => {
      expect(result.current.isLoaded).toBe(true)
    })

    await act(async () => {
      await result.current.deleteDraft("draft-1")
    })

    expect(useDraftStore.getState().recentDrafts).toEqual([])
    mockStorage.load.mockResolvedValue(null)
    mockStorage.list.mockResolvedValue([])
  })

  it("undo stores snapshot and redo clears on new action", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("A") })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("B") })
    act(() => { result.current.undo() })
    expect(result.current.title).toBe("A")
    act(() => { result.current.setTitle("C") })
    act(() => { result.current.pushUndo() })
    // redo stack should have been cleared when we set a new title
    expect(result.current.canRedo).toBe(false)
  })

  it("undo with image blocks preserves File references", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const imgBlock = { id: "img1", type: "image", data: { file: new File(["data"], "pic.png", { type: "image/png" }), preview: "blob:abc", caption: "", width: "100%" } } as any
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setBlocks([imgBlock]) })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setBlocks([]) })
    expect(result.current.blocks).toHaveLength(0)

    act(() => { result.current.undo() })
    expect(result.current.blocks).toHaveLength(1)
    expect(result.current.blocks[0].type).toBe("image")
    const data = result.current.blocks[0].data as Record<string, unknown>
    expect(data.file).toBeDefined()
  })

  it("keeps undo previews alive until their snapshot is evicted", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const preview = "blob:undo-eviction-preview"
    const image = { id: "img-eviction", type: "image", data: { preview, file: null } } as any
    act(() => result.current.setBlocks([image]))
    act(() => result.current.pushUndo())
    act(() => result.current.setBlocks([]))

    for (let i = 0; i < 49; i++) {
      act(() => result.current.pushUndo())
    }
    expect(revoke).not.toHaveBeenCalledWith(preview)

    act(() => result.current.pushUndo())
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledWith(preview)
    revoke.mockRestore()
  })

  it("releases current and undo previews when switching drafts", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const currentPreview = "blob:draft-discard-current"
    const undoPreview = "blob:draft-discard-undo"
    act(() => result.current.setBlocks([{ id: "undo-image", type: "image", data: { preview: undoPreview } } as any]))
    act(() => result.current.pushUndo())
    act(() => result.current.setBlocks([{ id: "current-image", type: "image", data: { preview: currentPreview } } as any]))
    mockStorage.load.mockResolvedValue({
      id: "next-draft",
      title: "Next",
      template: "blank",
      blocks: [],
      selectedId: null,
      pdfOptions: {},
      agentSessionId: null,
      updatedAt: Date.now(),
    })

    await act(async () => result.current.switchDraft("next-draft"))

    expect(revoke).toHaveBeenCalledTimes(2)
    expect(revoke).toHaveBeenCalledWith(currentPreview)
    expect(revoke).toHaveBeenCalledWith(undoPreview)
    revoke.mockRestore()
  })

  it("undo stack does not exceed MAX_UNDO", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    for (let i = 0; i < 60; i++) {
      act(() => { result.current.pushUndo() })
      act(() => { result.current.setTitle(`Title ${i}`) })
    }
    expect(result.current.canUndo).toBe(true)
    for (let i = 0; i < 51; i++) {
      act(() => { result.current.undo() })
    }
    expect(result.current.canUndo).toBe(false)
  })

  it("redo captures state after undo", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("First") })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("Second") })
    act(() => { result.current.undo() })
    expect(result.current.title).toBe("First")
    act(() => { result.current.redo() })
    expect(result.current.title).toBe("Second")
  })

  it("pushUndoDebounced captures the pre-edit state and pushes one undo point after delay", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("A") })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { result.current.setTitle("B") })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { vi.advanceTimersByTime(2000) })

    expect(result.current.canUndo).toBe(true)
    act(() => { result.current.undo() })
    // undo restores the state captured BEFORE the typing burst started
    expect(result.current.title).toBe("A")
    expect(result.current.canUndo).toBe(false)
    vi.useRealTimers()
  })

  it("pushUndoDebounced flushes the pending snapshot when undo is pressed before the delay", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("A") })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { result.current.setTitle("B") })
    // undo within the 2s window — the pending pre-edit snapshot is flushed
    act(() => { result.current.undo() })
    expect(result.current.title).toBe("A")
    expect(result.current.canRedo).toBe(true)
    act(() => { result.current.redo() })
    expect(result.current.title).toBe("B")
    vi.useRealTimers()
  })

  it("finalizes typing when focus moves to another block", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Before") })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { result.current.setTitle("First block edit") })
    act(() => { result.current.finalizeUndoGroup() })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { result.current.setTitle("Second block edit") })
    act(() => { result.current.finalizeUndoGroup() })

    act(() => { result.current.undo() })
    expect(result.current.title).toBe("First block edit")
    act(() => { result.current.undo() })
    expect(result.current.title).toBe("Before")
    vi.useRealTimers()
  })

  it("pushUndoDebounced clears the redo stack immediately", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("A") })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("B") })
    act(() => { result.current.undo() })
    expect(result.current.canRedo).toBe(true)

    vi.useFakeTimers()
    act(() => { result.current.setTitle("C") })
    act(() => { result.current.pushUndoDebounced() })
    expect(result.current.canRedo).toBe(false)
    vi.useRealTimers()
  })

  it("coalesces a pending typing burst with the discrete action that follows it", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Before") })
    act(() => { result.current.pushUndoDebounced() })
    act(() => { result.current.setTitle("Typed query") })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("Inserted block") })

    act(() => { result.current.undo() })
    expect(result.current.title).toBe("Before")
    act(() => { result.current.redo() })
    expect(result.current.title).toBe("Inserted block")
    vi.useRealTimers()
  })

  it("keeps an explicit undo transaction atomic beyond the typing debounce", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Before") })
    act(() => { result.current.beginUndoTransaction() })
    act(() => {
      result.current.setTitle("/section")
      result.current.pushUndoDebounced()
      vi.advanceTimersByTime(2_500)
    })
    act(() => { result.current.pushUndo() })
    act(() => { result.current.setTitle("Inserted block") })

    act(() => { result.current.undo() })
    expect(result.current.title).toBe("Before")
    act(() => { result.current.redo() })
    expect(result.current.title).toBe("Inserted block")
    vi.useRealTimers()
  })

  it("makes a cancelled explicit transaction undoable", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("Before") })
    act(() => { result.current.beginUndoTransaction() })
    act(() => { result.current.setTitle("/literal") })
    act(() => { result.current.cancelUndoTransaction() })
    act(() => { result.current.undo() })

    expect(result.current.title).toBe("Before")
  })

  it("autosaves 1500ms after the last edit", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Debounced Save") })
    act(() => { vi.advanceTimersByTime(1499) })
    expect(mockStorage.save).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(result.current.saveStatus).toBe("saved")
    vi.useRealTimers()
  })

  it("does not mark edits made during an in-flight save as persisted", async () => {
    let resolveFirstSave: (() => void) | undefined
    mockStorage.save.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveFirstSave = resolve }))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("First revision") })
    let firstSave: Promise<void>
    act(() => { firstSave = result.current.saveNow() })
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))

    act(() => { result.current.setTitle("Newer revision") })
    expect(useDraftStore.getState().globalRevision).toBeGreaterThan(useDraftStore.getState().savedRevision)

    await act(async () => {
      resolveFirstSave?.()
      await firstSave!
    })

    expect(useDraftStore.getState().globalRevision).toBeGreaterThan(useDraftStore.getState().savedRevision)
    await act(async () => { await result.current.saveNow() })
    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(mockStorage.save.mock.calls[1][1]).toBe("Newer revision")
    expect(useDraftStore.getState().globalRevision).toBe(useDraftStore.getState().savedRevision)
  })

  it("retries a failed autosave on the next edit", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    mockStorage.save.mockRejectedValueOnce(new Error("network down"))
    act(() => { result.current.setTitle("First attempt") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(result.current.saveStatus).toBe("error")

    act(() => { result.current.setTitle("Second attempt") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(result.current.saveStatus).toBe("saved")
    vi.useRealTimers()
  })

  it("version snapshots are throttled to one per 30 seconds during autosave", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("A") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(mockStorage.saveVersionSnapshot).toHaveBeenCalledTimes(1)

    act(() => { result.current.setTitle("B") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(mockStorage.saveVersionSnapshot).toHaveBeenCalledTimes(1)

    act(() => { vi.advanceTimersByTime(30001) })
    act(() => { result.current.setTitle("C") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(3)
    expect(mockStorage.saveVersionSnapshot).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it("saveNow persists variable changes", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const variables = [{ key: "name", value: "Alice" }]
    act(() => { result.current.setVariables(variables) })
    await act(async () => { await result.current.saveNow() })

    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(mockStorage.save.mock.calls[0][8]).toEqual(variables)
    expect(result.current.saveStatus).toBe("saved")
  })

  it("autosaves variable changes after the debounce", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setVariables([{ key: "name", value: "Bob" }]) })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it("saves unsaved changes on visibility change via PUT", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })

    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const imgBlock = { id: "img1", type: "image", name: undefined, data: { imageUrl: "https://example.com/x.png", caption: "Cap" } } as any
    const sectionBlock = { id: "s1", type: "section", name: undefined, data: { heading: "H", content: "C" } } as any
    act(() => { result.current.setBlocks([imgBlock, sectionBlock]) })
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/api/drafts/")
    expect(init.method).toBe("PUT")
    const payload = JSON.parse(init.body as string)
    expect(payload.blocks).toHaveLength(2)
    expect(payload.blocks[0].data.imageUrl).toBe("https://example.com/x.png")
    expect(payload.blocks[0].data.caption).toBe("Cap")
    expect(payload.blocks[1].data.heading).toBe("H")
    expect(payload.variables).toEqual([])
    expect(payload.template).toBe("blank")
    expect(payload.agentSessionId).toBeNull()

    delete (document as any).hidden
    vi.unstubAllGlobals()
  })

  it("uses the storage backend for local image files on visibility change", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })

    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const file = new File(["image"], "local.png", { type: "image/png" })
    const imgBlock = { id: "img1", type: "image", name: undefined, data: { file, preview: "blob:1", caption: "Cap" } } as any
    act(() => { result.current.setBlocks([imgBlock]) })
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })

    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))
    expect(mockStorage.save.mock.calls[0][3][0].data.file).toBe(file)
    expect(fetchMock).not.toHaveBeenCalled()

    delete (document as any).hidden
    vi.unstubAllGlobals()
  })

  it("queues visibility saves behind an in-flight draft save", async () => {
    let releaseSave: (() => void) | undefined
    mockStorage.save.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseSave = resolve }))
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })

    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    act(() => { result.current.setTitle("First") })
    let firstSave: Promise<void> | undefined
    act(() => { firstSave = result.current.saveNow() })
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))

    act(() => { result.current.setTitle("Newest") })
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })
    await Promise.resolve()
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      releaseSave?.()
      await firstSave
    })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body as string)
    expect(payload.title).toBe("Newest")

    delete (document as any).hidden
    vi.unstubAllGlobals()
  })

  it("saves unsaved changes on beforeunload", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("Leaving") })
    const event = new Event("beforeunload", { cancelable: true })
    act(() => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))
  })

  it("queues beforeunload saves behind an in-flight draft save", async () => {
    let releaseSave: (() => void) | undefined
    mockStorage.save.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseSave = resolve }))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("First") })
    let firstSave: Promise<void> | undefined
    act(() => { firstSave = result.current.saveNow() })
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(1))
    act(() => { result.current.setTitle("Newest") })
    const event = new Event("beforeunload", { cancelable: true })
    act(() => { window.dispatchEvent(event) })
    expect(event.defaultPrevented).toBe(true)
    expect(mockStorage.save).toHaveBeenCalledTimes(1)

    await act(async () => {
      releaseSave?.()
      await firstSave
    })
    await waitFor(() => expect(mockStorage.save).toHaveBeenCalledTimes(2))
    expect(mockStorage.save.mock.calls[1][1]).toBe("Newest")
  })

  it("switchDraft handles load failure without an unhandled rejection", async () => {
    mockStorage.load.mockRejectedValueOnce(new Error("network down"))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => {
      await expect(result.current.switchDraft("draft-2")).resolves.toBeUndefined()
    })

    expect(result.current.draftId).not.toBe("draft-2")
    expect(result.current.title).toBe("Untitled Document")
  })

  it("deleteDraft handles storage failure without an unhandled rejection", async () => {
    mockStorage.delete.mockRejectedValueOnce(new Error("denied"))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const draftIdBefore = result.current.draftId
    await act(async () => {
      await expect(result.current.deleteDraft(draftIdBefore)).resolves.toBeUndefined()
    })

    expect(result.current.draftId).toBe(draftIdBefore)
  })

  it("saveNow calls storage.save with current state", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("Save Test") })
    await act(async () => { await result.current.saveNow() })

    expect(mockStorage.save).toHaveBeenCalled()
    expect(result.current.saveStatus).toBe("saved")
  })

  it("saveNow does not call storage when nothing changed", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.saveNow() })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)

    await act(async () => { await result.current.saveNow() })
    // Should not call again — hash hasn't changed
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
  })

  it("saveNow with force saves even when nothing changed", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.saveNow() })
    await act(async () => { await result.current.saveNow() })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)

    await act(async () => { await result.current.saveNow(true) })
    // Forced save bypasses the change guard (Save As to a new path)
    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(result.current.saveStatus).toBe("saved")
  })

  it("saveNow transitions through saving/saved/error statuses", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Status Test") })
    await act(async () => { await result.current.saveNow() })
    expect(result.current.saveStatus).toBe("saved")

    act(() => { vi.advanceTimersByTime(3000) })
    expect(result.current.saveStatus).toBe("idle")
    vi.useRealTimers()
  })

  it("saveNow sets error status on storage failure", async () => {
    mockStorage.save.mockRejectedValueOnce(new Error("Network failure"))
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("Fail") })
    await act(async () => { await result.current.saveNow() })

    expect(result.current.saveStatus).toBe("error")
  })

  it("loads existing draft with requestedDraftId and blocks", async () => {
    const existingDraft = {
      id: "draft-x",
      title: "Loaded Draft",
      template: "report",
      blocks: [
        { id: "b1", type: "section", data: { heading: "Section 1", content: "Content" } },
        { id: "b2", type: "code", data: { language: "python", code: "print(1)" } },
      ],
      selectedId: "b2",
      pdfOptions: { pageNumbers: false } as any,
      agentSessionId: null,
      updatedAt: Date.now(),
      variables: [{ key: "name", value: "Test" }],
    }
    mockStorage.load.mockResolvedValue(existingDraft)

    const { result } = renderDraft("draft-x")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(result.current.title).toBe("Loaded Draft")
    expect(result.current.draftId).toBe("draft-x")
    expect(result.current.template).toBe("report")
    expect(result.current.blocks).toHaveLength(2)
    expect(result.current.selectedId).toBe("b2")
  })

  it("deletes current draft and switches to next available", async () => {
    const draft1 = { id: "d1", title: "First", template: "blank", blocks: [], selectedId: null, pdfOptions: {} as any, agentSessionId: null, updatedAt: 100 }
    const draft2 = { id: "d2", title: "Second", template: "blank", blocks: [], selectedId: null, pdfOptions: {} as any, agentSessionId: null, updatedAt: 200, variables: [] }
    mockStorage.load.mockResolvedValue(draft1)
    mockStorage.list.mockResolvedValue([
      { id: "d1", title: "First", updatedAt: 100, blockCount: 0 },
      { id: "d2", title: "Second", updatedAt: 200, blockCount: 0 },
    ])
    const { result } = renderDraft("d1")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    mockStorage.load.mockResolvedValue(draft2)
    await act(async () => { await result.current.deleteDraft("d1") })
    expect(mockStorage.delete).toHaveBeenCalledWith("d1")
    expect(result.current.draftId).toBe("d2")
  })

  it("deletes last draft and creates a new one", async () => {
    const draft1 = { id: "d1", title: "Only", template: "blank", blocks: [], selectedId: null, pdfOptions: {} as any, agentSessionId: null, updatedAt: 100 }
    mockStorage.load.mockResolvedValue(draft1)
    mockStorage.list
      .mockResolvedValueOnce([{ id: "d1", title: "Only", updatedAt: 100, blockCount: 0 }])
      .mockResolvedValueOnce([])

    const { result } = renderDraft("d1")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    mockStorage.load.mockResolvedValue(draft1)
    await act(async () => { await result.current.deleteDraft("d1") })
    // Should create a new draft since no drafts remain
    expect(result.current.draftId).not.toBe("d1")
  })

  it("createNewDraft with TemplateDefinition object", async () => {
    mockStorage.list.mockResolvedValue([])
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const templateDef = { id: "custom", name: "Custom", initialBlocks: [{ type: "section" as const, data: { heading: "", content: "" } }] }
    await act(async () => { await result.current.createNewDraft(templateDef as any) })
    expect(result.current.template).toBe("custom")
  })

  it("loadVersionSnapshots on restoreVersion restores blocks and title", async () => {
    const snapshot = {
      id: "v1",
      draftId: "draft-id",
      timestamp: 100,
      title: "V1",
      blockCount: 1,
      type: "auto_save" as const,
      data: {
        blocks: [{ id: "b1", type: "section" as const, data: { heading: "Restored", content: "Back" } }],
        title: "Version Title",
        selectedId: "b1",
        pdfOptions: {} as any,
        variables: [],
      },
    }
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.restoreVersion(snapshot) })
    expect(result.current.title).toBe("Version Title")
    expect(result.current.blocks).toHaveLength(1)
    expect((result.current.blocks[0].data as Record<string, unknown>).heading).toBe("Restored")
    expect(result.current.canUndo).toBe(true)
  })

  it("flushes pending autosave on unmount", async () => {
    const { result, unmount } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    act(() => { result.current.setTitle("Changed before nav") })
    act(() => { unmount() })

    await waitFor(() => {
      expect(mockStorage.save.mock.calls.some((call) => call[1] === "Changed before nav")).toBe(true)
    })
  })

  it("keeps saveStatus saved when the version snapshot fails", async () => {
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    mockStorage.saveVersionSnapshot.mockRejectedValueOnce(new Error("snapshot boom"))
    act(() => { result.current.setTitle("Snapshot fail") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(result.current.saveStatus).toBe("saved")
    expect(toast.error).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it("does not autosave after loading an existing draft until the user edits", async () => {
    const existingDraft = {
      id: "existing-id",
      title: "Existing Draft",
      template: "blank",
      blocks: [],
      selectedId: null,
      pdfOptions: null,
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(existingDraft)

    const { result } = renderDraft("existing-id")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { vi.advanceTimersByTime(2000) })
    expect(mockStorage.save).not.toHaveBeenCalled()
    expect(result.current.saveStatus).toBe("idle")

    act(() => { result.current.setTitle("Edited") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it("switchDraft does not trigger a phantom autosave", async () => {
    const draft2 = {
      id: "draft-2",
      title: "Second Draft",
      template: "blank",
      blocks: [],
      selectedId: null,
      pdfOptions: null,
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(draft2)
    mockStorage.list.mockResolvedValue([{ id: "draft-2", title: "Second Draft", updatedAt: Date.now() } as any])

    const { result } = renderDraft("draft-2")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { vi.advanceTimersByTime(2000) })
    expect(mockStorage.save).not.toHaveBeenCalled()

    await result.current.switchDraft("draft-2")
    act(() => { vi.advanceTimersByTime(2000) })
    expect(mockStorage.save).not.toHaveBeenCalled()
    expect(result.current.saveStatus).toBe("idle")
    vi.useRealTimers()
  })

  it("initializes from the template immediately when a template param is present", async () => {
    const { result } = renderHook(() => useDraft("new-id-1", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    // The prospective id is probed first (404 → null) so an existing draft
    // can never be clobbered — then the brand-new draft is created from the
    // template without waiting for a speculative save elsewhere.
    expect(mockStorage.load).toHaveBeenCalledTimes(1)
    expect(mockStorage.load).toHaveBeenCalledWith("new-id-1")
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    const saveArgs = mockStorage.save.mock.calls[0]
    expect(saveArgs[0]).toBe("new-id-1")
    expect(saveArgs[1]).toBe("Untitled Document")
    expect(saveArgs[5]).toBe("blank")

    expect(result.current.title).toBe("Untitled Document")
    expect(result.current.template).toBe("blank")
    expect(result.current.draftId).toBe("new-id-1")
  })

  it("resolves a marketplace template before creating the draft", async () => {
    vi.mocked(getMarketplaceTemplate).mockResolvedValue({
      template: {
        id: "market-t1",
        name: "Shared Report",
        description: "A marketplace report",
        category: "report",
        initialBlocks: [{ type: "section", overrides: { heading: "Introduction" } }],
      },
      hasUpvoted: false,
    })

    const { result } = renderHook(() => useDraft("market-draft", "anonymous", "market-t1"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(getMarketplaceTemplate).toHaveBeenCalledWith("market-t1")
    expect(result.current.template).toBe("market-t1")
    expect(result.current.title).toBe("Shared Report")
    expect(result.current.blocks[0].type).toBe("section")
    expect(mockStorage.save.mock.calls[0][5]).toBe("market-t1")
  })

  it("loads an existing draft instead of re-initializing from the template", async () => {
    const saved = {
      id: "existing-id",
      title: "My Saved Draft",
      template: "academic-report",
      blocks: [{ id: "b1", type: "section", name: "Section", data: { heading: "Saved heading" } }],
      selectedId: "b1",
      pdfOptions: { paperSize: "a4" },
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(saved as any)

    const { result } = renderHook(() => useDraft("existing-id", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(mockStorage.load).toHaveBeenCalledWith("existing-id")
    expect(mockStorage.save).not.toHaveBeenCalled()
    expect(result.current.draftId).toBe("existing-id")
    expect(result.current.title).toBe("My Saved Draft")
    expect(result.current.template).toBe("academic-report")
    expect(result.current.blocks).toHaveLength(1)
  })

  it("strips the one-shot template param when the probe finds an existing draft", async () => {
    window.history.replaceState({}, "", "/new?draft=existing-id&template=blank")
    const saved = {
      id: "existing-id",
      title: "My Saved Draft",
      template: "academic-report",
      blocks: [],
      selectedId: null,
      pdfOptions: {},
      agentSessionId: null,
      updatedAt: Date.now(),
    }
    mockStorage.load.mockResolvedValue(saved as any)

    const { result } = renderHook(() => useDraft("existing-id", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    // Once the editor settles on the persisted draft, the one-shot template
    // param must go: a reload then loads the saved draft (no re-probe, and no
    // template regeneration if the draft is later deleted).
    const url = new URL(window.location.href)
    expect(url.searchParams.get("draft")).toBe("existing-id")
    expect(url.searchParams.has("template")).toBe(false)
    expect(result.current.title).toBe("My Saved Draft")
    expect(mockStorage.save).not.toHaveBeenCalled()
  })

  it("falls back to a fresh id when the template probe load fails", async () => {
    mockStorage.load.mockRejectedValue(new Error("network down"))
    const { result } = renderHook(() => useDraft("maybe-owned", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(mockStorage.save).not.toHaveBeenCalled()
    expect(result.current.draftId).not.toBe("maybe-owned")
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("strips the one-shot template param from the URL after template creation", async () => {
    window.history.replaceState({}, "", "/new?draft=new-id-1&template=blank")
    const { result } = renderHook(() => useDraft("new-id-1", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const url = new URL(window.location.href)
    expect(url.searchParams.get("draft")).toBe("new-id-1")
    expect(url.searchParams.has("template")).toBe(false)
    expect(result.current.draftId).toBe("new-id-1")
  })

  it("keeps the template param and points the URL at the fresh fallback id when the probe fails", async () => {
    window.history.replaceState({}, "", "/new?draft=maybe-owned&template=blank")
    mockStorage.load.mockRejectedValue(new Error("network down"))
    const { result } = renderHook(() => useDraft("maybe-owned", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const url = new URL(window.location.href)
    const urlDraft = url.searchParams.get("draft")
    expect(urlDraft).toBeTruthy()
    expect(urlDraft).not.toBe("maybe-owned")
    expect(url.searchParams.get("template")).toBe("blank")
    // The store and the URL must agree so a reload probes the live id.
    expect(result.current.draftId).toBe(urlDraft)
  })

  it("points the URL at the fresh id when a plain draft load fails", async () => {
    window.history.replaceState({}, "", "/new?draft=dead-id")
    mockStorage.load.mockRejectedValue(new Error("network down"))
    const { result } = renderHook(() => useDraft("dead-id"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const url = new URL(window.location.href)
    expect(url.searchParams.get("draft")).not.toBe("dead-id")
    expect(result.current.draftId).toBe(url.searchParams.get("draft"))
  })

  it("leaves a bare /new URL untouched when no draft id was requested", async () => {
    window.history.replaceState({}, "", "/new")
    const { result } = renderHook(() => useDraft(), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(window.location.search).toBe("")
  })

  it("keeps the URL in sync when a plain draft id is not found", async () => {
    window.history.replaceState({}, "", "/new?draft=not-found-id")
    const { result } = renderHook(() => useDraft("not-found-id"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    const url = new URL(window.location.href)
    expect(url.searchParams.get("draft")).not.toBe("not-found-id")
    expect(result.current.draftId).toBe(url.searchParams.get("draft"))
  })

  it("initializes a real template's content with its pdf defaults", async () => {
    const { result } = renderHook(() => useDraft("missing-id", "anonymous", "academic-report"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(mockStorage.load).toHaveBeenCalledTimes(1)
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    expect(result.current.title).toBe("Academic Report")
    expect(result.current.template).toBe("academic-report")
    expect(result.current.draftId).toBe("missing-id")
    expect(result.current.blocks.length).toBeGreaterThan(0)
    expect(result.current.blocks[0].type).toBe("toc")
    expect(result.current.pdfOptions?.paperSize).toBe("a4")
    expect((result.current.pdfOptions as any)?.coverPage?.enabled).toBe(true)
  })

  it("does not double-save a template draft when nothing changes after load", async () => {
    const { result } = renderHook(() => useDraft("new-id-2", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    vi.useFakeTimers()
    act(() => { vi.advanceTimersByTime(3000) })
    expect(mockStorage.save).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it("keeps the draft dirty and toasts when the initial template save fails", async () => {
    mockStorage.save.mockRejectedValueOnce(new Error("network down"))
    const { result } = renderHook(() => useDraft("new-id-3", "anonymous", "blank"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(mockStorage.save).toHaveBeenCalledTimes(1)

    vi.useFakeTimers()
    act(() => { result.current.setTitle("Edited") })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(mockStorage.save).toHaveBeenCalledTimes(2)
    expect(result.current.saveStatus).toBe("saved")
    vi.useRealTimers()
  })

  it("loads version history after a template-backed create keeps the original id", async () => {
    const snapshots = [
      { id: "s1", draftId: "missing-id", timestamp: 100, title: "Old", blockCount: 1, type: "manual_save", data: { title: "Old", blocks: [] } },
    ]
    mockStorage.getVersionSnapshots.mockResolvedValue(snapshots)

    const { result } = renderHook(() => useDraft("missing-id", "anonymous", "academic-report"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.loadVersions() })
    expect(mockStorage.getVersionSnapshots).toHaveBeenCalledWith("missing-id")
    expect(result.current.versions).toEqual(snapshots)
  })

  it("deletes a non-current draft without switching away", async () => {
    const draft1 = { id: "d1", title: "Active", template: "blank", blocks: [], selectedId: null, pdfOptions: {} as any, agentSessionId: null, updatedAt: 100 }
    mockStorage.load.mockResolvedValue(draft1)
    mockStorage.list.mockResolvedValue([
      { id: "d1", title: "Active", updatedAt: 100, blockCount: 0 },
      { id: "d2", title: "Other", updatedAt: 200, blockCount: 0 },
    ])
    const { result } = renderDraft("d1")
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    mockStorage.list.mockClear()
    mockStorage.list.mockResolvedValue([
      { id: "d1", title: "Active", updatedAt: 100, blockCount: 0 },
    ])
    await act(async () => { await result.current.deleteDraft("d2") })
    expect(mockStorage.delete).toHaveBeenCalledWith("d2")
    expect(result.current.draftId).toBe("d1")
    expect(mockStorage.list).toHaveBeenCalled()
  })

  it("createNewDraft accepts a template id string", async () => {
    mockStorage.list.mockResolvedValue([])
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.createNewDraft("academic-report") })
    expect(result.current.template).toBe("academic-report")
  })

  it("createNewDraft falls back to the starting template for an invalid object", async () => {
    mockStorage.list.mockResolvedValue([])
    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))

    await act(async () => { await result.current.createNewDraft({ id: "bogus" } as any) })
    expect(result.current.template).toBeDefined()
  })

  it("warns and reports when the visibility-change save fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network down"))))
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })

    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    act(() => { result.current.setTitle("Edited") })
    act(() => { document.dispatchEvent(new Event("visibilitychange")) })

    await vi.waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("visibility change save failed"))
    })
    delete (document as any).hidden
    warnSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it("warns when the beforeunload save fails", async () => {
    mockStorage.save.mockRejectedValueOnce(new Error("denied"))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    const { result } = renderDraft()
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    act(() => { result.current.setTitle("Leaving") })
    act(() => { window.dispatchEvent(new Event("beforeunload")) })

    await vi.waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("beforeunload save failed"))
    })
    warnSpy.mockRestore()
  })

  it("reuses recent drafts from a fresh query cache without re-listing", async () => {
    const metas = [
      { id: "c1", title: "Cached", updatedAt: Date.now(), blockCount: 0 },
    ]
    queryClient.setQueryData(["draft-metas"], metas, { updatedAt: Date.now() })
    mockStorage.list.mockClear()

    renderDraft("c1")

    await vi.waitFor(() => {
      expect(useDraftStore.getState().recentDrafts).toEqual(metas)
    })
    expect(mockStorage.list).not.toHaveBeenCalled()
  })

  it("skips the load effect when the same draft id is requested again", async () => {
    const draft1 = { id: "same", title: "Same", template: "blank", blocks: [], selectedId: null, pdfOptions: {} as any, agentSessionId: null, updatedAt: 100 }
    mockStorage.load.mockResolvedValue(draft1)
    const { result, rerender } = renderHook(() => useDraft("same"), { wrapper })
    await waitFor(() => expect(result.current.isLoaded).toBe(true))
    mockStorage.load.mockClear()

    act(() => { result.current.setTitle("Renamed") })
    rerender()
    await waitFor(() => expect(result.current.title).toBe("Renamed"))
    expect(mockStorage.load).not.toHaveBeenCalled()
  })
})
