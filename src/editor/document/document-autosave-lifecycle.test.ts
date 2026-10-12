import { act, renderHook } from "@testing-library/react"
import { useRef } from "react"
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"

const { saveDocumentV2Mock, saveLocalDocumentV2Mock, saveDocumentSnapshotMock, loadDocumentV2Mock } = vi.hoisted(() => ({
  saveDocumentV2Mock: vi.fn(),
  saveLocalDocumentV2Mock: vi.fn(),
  saveDocumentSnapshotMock: vi.fn(),
  loadDocumentV2Mock: vi.fn(),
}))

vi.mock("@/lib/desktop-env", () => ({ isDesktop: vi.fn(() => false) }))

vi.mock("./storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./storage")>()
  return {
    ...actual,
    saveDocumentV2: saveDocumentV2Mock,
    saveLocalDocumentV2: saveLocalDocumentV2Mock,
    saveDocumentSnapshot: saveDocumentSnapshotMock,
    loadDocumentV2: loadDocumentV2Mock,
  }
})

import { DocumentStorageError } from "./storage"
import { resetDocumentStore, useDocumentStore } from "./store"
import { useDocumentAutosave } from "./use-document"
import { useDocumentLoader } from "./use-document-loader"
import { isDesktop } from "@/lib/desktop-env"

function editor(): PlateEditor {
  return {
    children: [{ id: "node-1", type: "p", children: [{ text: "content" }] }],
  } as unknown as PlateEditor
}

describe("document autosave lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-11T00:00:00.000Z"))
    resetDocumentStore()
    useDocumentStore.setState({
      isLoaded: true,
      id: "doc-1",
      title: "Document",
      createdAt: "2026-09-10T00:00:00.000Z",
      cloudVersion: 1,
      globalRevision: 0,
      savedRevision: 0,
    })
    saveDocumentV2Mock.mockReset().mockResolvedValue({ version: 2 })
    saveLocalDocumentV2Mock.mockReset().mockResolvedValue({ version: 2, filePath: "/Documents/doc-1.underleaf" })
    saveDocumentSnapshotMock.mockReset().mockResolvedValue("snapshot-1")
    loadDocumentV2Mock.mockReset().mockResolvedValue({ ok: false, reason: "network", message: "offline" })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true })
    vi.mocked(isDesktop).mockReturnValue(false)
  })

  it("waits for the idle window and keeps a max interval for continuous edits", async () => {
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => result.current.onValueChange())

    await act(async () => { await vi.advanceTimersByTimeAsync(2_999) })
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()
    act(() => result.current.onValueChange())
    await act(async () => { await vi.advanceTimersByTimeAsync(2_999) })
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(saveDocumentV2Mock).toHaveBeenCalledTimes(1)
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    unmount()
  })

  it("flushes dirty content immediately on pagehide with keepalive when bounded", async () => {
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => result.current.onValueChange())
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"))
      await Promise.resolve()
    })

    expect(saveDocumentV2Mock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ keepalive: true }),
    )
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    unmount()
  })

  it("recovers a transient failure at the reducer-defined backoff deadline", async () => {
    saveDocumentV2Mock
      .mockRejectedValueOnce(new DocumentStorageError("temporary", new Response(null, { status: 503 })))
      .mockResolvedValueOnce({ version: 3 })
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => result.current.onValueChange())

    await act(async () => {
      await result.current.saveNow()
    })
    expect(saveDocumentV2Mock).toHaveBeenCalledTimes(1)
    expect(useDocumentStore.getState().saveStatus).toBe("error")

    await act(async () => { await vi.advanceTimersByTimeAsync(999) })
    expect(saveDocumentV2Mock).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(saveDocumentV2Mock).toHaveBeenCalledTimes(2)
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    unmount()
  })

  it("surfaces a conflict without retrying it as a network failure", async () => {
    saveDocumentV2Mock.mockRejectedValueOnce(new DocumentStorageError("stale", new Response(null, { status: 409 })))
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => result.current.onValueChange())
    await act(async () => { await result.current.saveNow() })

    expect(useDocumentStore.getState().saveStatus).toBe("conflict")
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(saveDocumentV2Mock).toHaveBeenCalledTimes(1)
    unmount()
  })

  it("registers one online recovery listener for the composed lifecycle", () => {
    const addEventListener = vi.spyOn(window, "addEventListener")
    const { unmount } = renderHook(() => useDocumentAutosave(editor()))

    expect(addEventListener.mock.calls.filter(([type]) => type === "online")).toHaveLength(1)

    unmount()
    addEventListener.mockRestore()
  })

  it.each(["trashed", "deleted"] as const)("protects unsaved %s content on reload until the user discards it", async (availability) => {
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => {
      result.current.onValueChange()
      useDocumentStore.getState().setRemoteAvailability(availability)
    })
    const unloading = new Event("beforeunload", { cancelable: true })
    await act(async () => { window.dispatchEvent(unloading); await Promise.resolve() })
    expect(unloading.defaultPrevented).toBe(true)
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()
    expect(useDocumentStore.getState().globalRevision).toBeGreaterThan(useDocumentStore.getState().savedRevision)
    await act(async () => { result.current.discardPendingChanges(); await Promise.resolve() })
    const leavingAfterDiscard = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(leavingAfterDiscard)
    expect(leavingAfterDiscard.defaultPrevented).toBe(false)
    unmount()
  })

  it("saves a native document even when the browser reports offline", async () => {
    vi.mocked(isDesktop).mockReturnValue(true)
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false })
    useDocumentStore.getState().setFilePath("/Documents/doc-1.underleaf")
    const { result, unmount } = renderHook(() => useDocumentAutosave(editor()))
    act(() => result.current.onValueChange())

    await act(async () => { await result.current.saveNow() })

    expect(saveLocalDocumentV2Mock).toHaveBeenCalledTimes(1)
    expect(useDocumentStore.getState().saveStatus).toBe("saved")
    unmount()
  })

  it("flushes a scheduled edit before switching the loader to another draft", async () => {
    loadDocumentV2Mock.mockImplementation(async (id: string) => ({
      ok: true,
      document: {
        version: 2,
        schemaRevision: 2,
        id,
        title: id === "doc-1" ? "Document" : "Next document",
        content: [{ id: `${id}-node`, type: "p", children: [{ text: id }] }],
        variables: [],
        publishing: {},
        createdAt: "2026-09-10T00:00:00.000Z",
        updatedAt: "2026-09-11T00:00:00.000Z",
      },
      cloudVersion: id === "doc-1" ? 1 : 4,
    }))

    const editor = {
      children: [{ id: "doc-1-node", type: "p", children: [{ text: "unsaved old content" }] }],
    } as unknown as PlateEditor
    const { result, rerender, unmount } = renderHook(
      ({ selectedDraftId }: { selectedDraftId: string }) => {
        // The ref is kept inside this hook so the loader follows its normal
        // stable initial-content contract across a route change.
        const contentRef = useRef<Value | null>(null)
        useDocumentLoader({
          requestedId: selectedDraftId,
          creationRequested: false,
          initialContentRef: contentRef,
        })
        return useDocumentAutosave(editor)
      },
      { initialProps: { selectedDraftId: "doc-1" } },
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    act(() => result.current.onValueChange())
    expect(saveDocumentV2Mock).not.toHaveBeenCalled()

    await act(async () => {
      rerender({ selectedDraftId: "doc-2" })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(saveDocumentV2Mock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "doc-1",
        content: [{ id: "doc-1-node", type: "p", children: [{ text: "unsaved old content" }] }],
      }),
      expect.any(Object),
    )
    expect(useDocumentStore.getState().id).toBe("doc-2")
    unmount()
  })

  it("keeps the old draft active when the switch flush cannot be saved", async () => {
    loadDocumentV2Mock.mockImplementation(async (id: string) => ({
      ok: true,
      document: {
        version: 2,
        schemaRevision: 2,
        id,
        title: id === "doc-1" ? "Document" : "Next document",
        content: [{ id: `${id}-node`, type: "p", children: [{ text: id }] }],
        variables: [],
        publishing: {},
        createdAt: "2026-09-10T00:00:00.000Z",
        updatedAt: "2026-09-11T00:00:00.000Z",
      },
      cloudVersion: id === "doc-1" ? 1 : 4,
    }))
    saveDocumentV2Mock.mockRejectedValue(new DocumentStorageError("temporary", new Response(null, { status: 503 })))

    const editor = {
      children: [{ id: "doc-1-node", type: "p", children: [{ text: "unsaved old content" }] }],
    } as unknown as PlateEditor
    const onDraftIdChange = vi.fn()

    const { result, rerender, unmount } = renderHook(
      ({ selectedDraftId }: { selectedDraftId: string }) => {
        const contentRef = useRef<Value | null>(null)
        useDocumentLoader({
          requestedId: selectedDraftId,
          creationRequested: false,
          initialContentRef: contentRef,
          onDraftIdChange,
        })
        return useDocumentAutosave(editor)
      },
      { initialProps: { selectedDraftId: "doc-1" } },
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    onDraftIdChange.mockClear()
    act(() => result.current.onValueChange())

    await act(async () => {
      rerender({ selectedDraftId: "doc-2" })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(saveDocumentV2Mock).toHaveBeenCalled()
    expect(useDocumentStore.getState().id).toBe("doc-1")
    expect(useDocumentStore.getState().saveStatus).toBe("error")
    expect(onDraftIdChange).toHaveBeenLastCalledWith("doc-1")
    unmount()
  })

  it("finishes hydration when another tab already created an equivalent draft", async () => {
    resetDocumentStore()
    let attemptedDocument: Parameters<typeof saveDocumentV2Mock>[0] | undefined
    saveDocumentV2Mock.mockImplementation(async (document) => {
      attemptedDocument = document
      throw new DocumentStorageError("already created", new Response(null, { status: 409 }))
    })
    loadDocumentV2Mock
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })
      .mockImplementation(async () => ({
        ok: true,
        document: attemptedDocument,
        cloudVersion: 7,
      }))

    const onDraftIdChange = vi.fn()
    const { result, unmount } = renderHook(() => {
      const contentRef = useRef<Value | null>(null)
      useDocumentLoader({
        requestedId: "new-document",
        creationRequested: true,
        initialContentRef: contentRef,
        onDraftIdChange,
      })
      return contentRef
    })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(attemptedDocument).toBeDefined()
    expect(result.current.current).toEqual(attemptedDocument!.content)
    expect(useDocumentStore.getState()).toMatchObject({
      id: "new-document",
      cloudVersion: 7,
      isLoaded: true,
      saveStatus: "saved",
    })
    expect(onDraftIdChange).toHaveBeenLastCalledWith("new-document")
    unmount()
  })

  it("keeps a remounted editor loading until the same draft has hydrated into its fresh ref", async () => {
    resetDocumentStore()
    useDocumentStore.setState({ id: "doc-1", isLoaded: true, title: "Stale metadata" })
    let resolveLoad!: (value: unknown) => void
    loadDocumentV2Mock.mockReturnValue(new Promise((resolve) => { resolveLoad = resolve }))

    const { result, unmount } = renderHook(() => {
      const contentRef = useRef<Value | null>(null)
      useDocumentLoader({ requestedId: "doc-1", creationRequested: false, initialContentRef: contentRef })
      return contentRef
    })

    expect(useDocumentStore.getState().isLoaded).toBe(false)
    expect(result.current.current).toBeNull()

    const content = [{ id: "saved-node", type: "p", children: [{ text: "Saved content" }] }]
    await act(async () => {
      resolveLoad({
        ok: true,
        document: {
          version: 2,
          schemaRevision: 2,
          id: "doc-1",
          title: "Saved document",
          content,
          variables: [],
          publishing: {},
          createdAt: "2026-09-10T00:00:00.000Z",
          updatedAt: "2026-09-11T00:00:00.000Z",
        },
        cloudVersion: 3,
      })
      await Promise.resolve()
    })

    expect(useDocumentStore.getState()).toMatchObject({ isLoaded: true, title: "Saved document", cloudVersion: 3 })
    expect(result.current.current).toEqual(content)
    unmount()
  })
})
