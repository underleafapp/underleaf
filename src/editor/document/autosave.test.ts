import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"

vi.mock("./storage", () => ({
  saveDocumentV2: vi.fn(async () => ({ version: 8 })),
  saveDocumentSnapshot: vi.fn(async () => "snapshot-1"),
  loadDocumentV2: vi.fn(),
}))

import { saveDocumentV2 } from "./storage"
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
})
