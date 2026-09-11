import { act, renderHook } from "@testing-library/react"
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"

const { saveDocumentV2Mock, saveDocumentSnapshotMock, loadDocumentV2Mock } = vi.hoisted(() => ({
  saveDocumentV2Mock: vi.fn(),
  saveDocumentSnapshotMock: vi.fn(),
  loadDocumentV2Mock: vi.fn(),
}))

vi.mock("./storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./storage")>()
  return {
    ...actual,
    saveDocumentV2: saveDocumentV2Mock,
    saveDocumentSnapshot: saveDocumentSnapshotMock,
    loadDocumentV2: loadDocumentV2Mock,
  }
})

import { DocumentStorageError } from "./storage"
import { resetDocumentStore, useDocumentStore } from "./store"
import { useDocumentAutosave } from "./use-document"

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
    saveDocumentSnapshotMock.mockReset().mockResolvedValue("snapshot-1")
    loadDocumentV2Mock.mockReset().mockResolvedValue({ ok: false, reason: "network", message: "offline" })
  })

  afterEach(() => {
    vi.useRealTimers()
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
})
