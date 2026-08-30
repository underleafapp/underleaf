import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"

vi.mock("./storage", () => ({
  saveDocumentV2: vi.fn(async () => ({ version: 8 })),
  patchDocumentV2: vi.fn(async () => ({ version: 8 })),
  saveDocumentSnapshot: vi.fn(async () => "snapshot-1"),
  loadDocumentV2: vi.fn(),
}))

import { patchDocumentV2, saveDocumentV2 } from "./storage"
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

  it("does not delete a node represented by Plate as remove plus insert with the same id", async () => {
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

    expect(patchDocumentV2).toHaveBeenCalledWith("doc-1", expect.objectContaining({
      changedNodes: [{ id: "node-1", node: replacement }],
      mutationId: expect.any(String),
    }))
    expect(patchDocumentV2.mock.calls[0]?.[1]).not.toMatchObject({ changedNodes: expect.arrayContaining([{ id: "node-1", delete: true }]) })
    expect(saveDocumentV2).not.toHaveBeenCalled()
    unmount()
  })

  it("keeps edits made during an in-flight save for the next patch", async () => {
    useDocumentStore.setState({ globalRevision: 1, savedRevision: 1 })
    const original = { id: "node-1", type: "p", children: [{ text: "Original" }] }
    const first = { id: "node-1", type: "p", children: [{ text: "First" }] }
    const second = { id: "node-1", type: "p", children: [{ text: "Second" }] }
    const editor = { children: [original] } as unknown as PlateEditor
    let resolveFirst: ((value: { version: number }) => void) | undefined
    vi.mocked(patchDocumentV2)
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

    expect(patchDocumentV2).toHaveBeenCalledTimes(2)
    expect(patchDocumentV2.mock.calls[1]?.[1]).toMatchObject({
      baseVersion: 8,
      changedNodes: [{ id: "node-1", node: second }],
    })
    unmount()
  })
})
