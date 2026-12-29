import { cleanup, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { flushDesktopSave, useDesktopRoom } from "./use-desktop-room"

const paragraph = (text: string) => ({ id: "a", type: "p", children: [{ text }] })

describe("useDesktopRoom", () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    resetDocumentStore()
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  it("acknowledges close only after edits made during the first save are written", async () => {
    vi.useFakeTimers()
    const result = { fileDigest: "saved", merged: null, keptEditorBlocks: [], written: true }
    let finish!: (value: typeof result) => void
    const saveDelta = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve })).mockResolvedValue(result)
    const onFlush = vi.fn((_callback: () => Promise<void>) => () => {})
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      editor: { saveDelta, onFlush, onChanged: () => () => {}, close: vi.fn() },
    }
    useDocumentStore.setState({ isLoaded: true, id: "doc", live: { sessionId: "file:/a.underleaf", message: null, disk: null } })
    const editor = { children: [paragraph("one")] }
    renderHook(() => useDesktopRoom(editor as unknown as PlateEditor))
    useDocumentStore.getState().touchContent()
    const [flush] = onFlush.mock.calls[0]
    const pending = flush()
    expect(saveDelta).toHaveBeenCalledTimes(1)
    editor.children = [paragraph("two")]
    useDocumentStore.getState().touchContent()
    finish(result)
    await pending
    expect(saveDelta).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(saveDelta.mock.calls[1][1])).toContain("two")
    expect(useDocumentStore.getState().savedRevision).toBe(useDocumentStore.getState().globalRevision)
    saveDelta.mockRejectedValueOnce(new Error("disk full"))
    useDocumentStore.getState().touchContent()
    await expect(flushDesktopSave()).rejects.toThrow("aren't saved")
  })

  it.each([false, true])("sends edits made during a save on pagehide (manual flush: %s)", (manualFlush) => {
    vi.useFakeTimers()
    const saveDelta = vi.fn((..._args: unknown[]) => new Promise<never>(() => {}))
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      editor: { saveDelta, onChanged: () => () => {}, close: vi.fn(async () => {}) },
    }
    useDocumentStore.setState({ isLoaded: true, id: "doc", live: { sessionId: "file:/a.underleaf", message: null, disk: null } })
    const editor = { children: [paragraph("one")] }
    renderHook(() => useDesktopRoom(editor as unknown as PlateEditor))
    const type = (text: string) => {
      editor.children = [paragraph(text)]
      useDocumentStore.getState().touchContent()
    }

    type("one two")
    vi.advanceTimersByTime(300)
    expect(saveDelta).toHaveBeenCalledTimes(1)
    type("one two three")
    if (manualFlush) void flushDesktopSave()
    window.dispatchEvent(new Event("pagehide"))

    expect(saveDelta).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(saveDelta.mock.calls[1][1])).toContain("one two three")
  })
})
