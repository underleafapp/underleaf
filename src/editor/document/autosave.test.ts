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
      { clientVersion: 7 },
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
})
