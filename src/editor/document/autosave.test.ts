import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"

vi.mock("./storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./storage")>()
  return {
    ...actual,
    saveDocumentV2: vi.fn(async () => ({ version: 8 })),
    saveDocumentSnapshot: vi.fn(async () => "snapshot-1"),
    loadDocumentV2: vi.fn(),
    DocumentStorageError: class DocumentStorageError extends Error {
      status?: number
      constructor(message: string, cause?: unknown) {
        super(message)
        this.name = "DocumentStorageError"
        this.status = cause instanceof Response ? cause.status : undefined
      }
    },
  }
})

import { DocumentStorageError, loadDocumentV2, saveDocumentSnapshot, saveDocumentV2 } from "./storage"
import { useDocumentAutosave } from "./use-document"
import { resetDocumentStore, useDocumentStore } from "./store"

describe("useDocumentAutosave", () => {
  beforeEach(() => {
    resetDocumentStore()
    vi.clearAllMocks()
    useDocumentStore.setState({
      isLoaded: true,
      id: "doc-1",
      title: "Document",
      createdAt: "2026-08-25T10:00:00.000Z",
      cloudVersion: 7,
      globalRevision: 1,
      savedRevision: 0,
    })
    vi.mocked(saveDocumentV2).mockReset().mockResolvedValue({ version: 8 })
    vi.mocked(loadDocumentV2).mockReset()
  })

  it("saves the live Plate children without a content mirror", async () => {
    const children = [
      { id: "node-1", type: "p", children: [{ text: "Saved directly" }] },
    ]
    const editor = { children } as unknown as PlateEditor
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    await act(async () => {
      await result.current.saveNow()
    })

    expect(saveDocumentV2).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 2,
        id: "doc-1",
        content: children,
      }),
      expect.objectContaining({ clientVersion: 7, mutationId: expect.any(String) }),
    )
    expect(useDocumentStore.getState().cloudVersion).toBe(8)
    expect(useDocumentStore.getState().savedRevision).toBe(1)
    unmount()
  })

  it("bumps the metadata revision when Plate reports a value change", () => {
    const editor = { children: [] } as unknown as PlateEditor
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))
    const before = useDocumentStore.getState().globalRevision

    act(() => {
      result.current.onValueChange()
    })

    expect(useDocumentStore.getState().globalRevision).toBe(before + 1)
    unmount()
  })

  it("persists folderId during saveNow", async () => {
    useDocumentStore.setState({ folderId: "folder-123" })
    const children = [{ id: "n1", type: "p", children: [{ text: "Content" }] }]
    const editor = { children } as unknown as PlateEditor
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    await act(async () => {
      await result.current.saveNow()
    })

    expect(saveDocumentV2).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 2,
        id: "doc-1",
        folderId: "folder-123",
      }),
      expect.any(Object),
    )
    unmount()
  })

  it("persists a replacement node as the next full document", async () => {
    useDocumentStore.setState({ globalRevision: 1, savedRevision: 1 })
    const original = { id: "node-1", type: "p", children: [{ text: "Original" }] }
    const replacement = { id: "node-1", type: "p", children: [{ text: "Replacement" }] }
    const editor = {
      children: [original],
    } as unknown as PlateEditor
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    ;(editor.children as any)[0] = replacement
    act(() => { result.current.onValueChange() })
    await act(async () => { await result.current.saveNow() })

    expect(saveDocumentV2).toHaveBeenCalledWith(expect.objectContaining({
      content: [replacement],
    }), expect.objectContaining({ clientVersion: 7, mutationId: expect.any(String) }))
    unmount()
  })

  it("keeps edits made during an in-flight save for the next full save", async () => {
    useDocumentStore.setState({ globalRevision: 1, savedRevision: 1 })
    const original = { id: "node-1", type: "p", children: [{ text: "Original" }] }
    const first = { id: "node-1", type: "p", children: [{ text: "First" }] }
    const second = { id: "node-1", type: "p", children: [{ text: "Second" }] }
    const editor = { children: [original] } as unknown as PlateEditor
    let resolveFirst: ((value: { version: number }) => void) | undefined
    vi.mocked(saveDocumentV2)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ version: 9 })
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    ;(editor.children as any)[0] = first
    act(() => { result.current.onValueChange() })
    const inFlight = result.current.saveNow()
    ;(editor.children as any)[0] = second
    act(() => { result.current.onValueChange() })
    resolveFirst?.({ version: 8 })
    await act(async () => { await inFlight })
    await act(async () => { await result.current.saveNow() })

    expect(saveDocumentV2).toHaveBeenCalledTimes(2)
    expect(saveDocumentV2.mock.calls[1]?.[0]).toMatchObject({ content: [second] })
    expect(saveDocumentV2.mock.calls[1]?.[1]).toMatchObject({ clientVersion: 8 })
    unmount()
  })

  it("reconciles a stale save when the remote document is identical", async () => {
    const children = [{ id: "node-1", type: "p", children: [{ text: "Same content" }] }]
    const editor = { children } as unknown as PlateEditor
    const remote = {
      version: 2 as const,
      schemaRevision: 2 as const,
      id: "doc-1",
      title: "Document",
      content: children,
      variables: [],
      publishing: {},
      createdAt: "2026-08-25T10:00:00.000Z",
      updatedAt: "2026-08-25T10:01:00.000Z",
    }
    vi.mocked(saveDocumentV2)
      .mockRejectedValueOnce(new DocumentStorageError("conflict", new Response(null, { status: 409 })))
      .mockResolvedValueOnce({ version: 9 })
    vi.mocked(loadDocumentV2).mockResolvedValue({ ok: true, document: remote, cloudVersion: 8 })
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    act(() => { result.current.onValueChange() })
    await act(async () => { await result.current.saveNow() })

    expect(loadDocumentV2).toHaveBeenCalledWith("doc-1", { retryNotFound: true })
    expect(saveDocumentV2).toHaveBeenCalledTimes(2)
    expect(saveDocumentV2.mock.calls[1]?.[1]).toMatchObject({ clientVersion: 8 })
    expect(useDocumentStore.getState().cloudVersion).toBe(9)
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    unmount()
  })

  it("captures another history snapshot after the 60-second cadence", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-08T00:00:00.000Z"))
    const editor = { children: [{ id: "node-1", type: "p", children: [{ text: "First" }] }] } as unknown as PlateEditor
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    await act(async () => { await result.current.saveNow() })
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(1)

    ;(editor as any).children = [{ id: "node-1", type: "p", children: [{ text: "Second" }] }]
    useDocumentStore.getState().touchContent()
    vi.advanceTimersByTime(60_000)
    await act(async () => { await result.current.saveNow() })
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(1)

    ;(editor as any).children = [{ id: "node-1", type: "p", children: [{ text: "Third" }] }]
    useDocumentStore.getState().touchContent()
    vi.advanceTimersByTime(1)
    await act(async () => { await result.current.saveNow() })
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(2)
    unmount()
    vi.useRealTimers()
  })

  it("retries a failed history snapshot on the next successful document save", async () => {
    const editor = { children: [{ id: "node-1", type: "p", children: [{ text: "Snapshot retry" }] }] } as unknown as PlateEditor
    vi.mocked(saveDocumentSnapshot)
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce("snapshot-2")
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor))

    await act(async () => {
      await result.current.saveNow()
      await Promise.resolve()
    })
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(1)

    useDocumentStore.getState().touchContent()
    await act(async () => {
      await result.current.saveNow()
      await Promise.resolve()
    })
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(2)
    unmount()
  })
})
