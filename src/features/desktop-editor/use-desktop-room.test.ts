import { renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PlateEditor } from "platejs/react"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { useDesktopRoom } from "./use-desktop-room"

const paragraph = (text: string) => ({ id: "a", type: "p", children: [{ text }] })

describe("useDesktopRoom", () => {
  afterEach(() => {
    vi.useRealTimers()
    resetDocumentStore()
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  it("sends what was typed during a save when the page closes before it finishes", () => {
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
    window.dispatchEvent(new Event("pagehide"))

    expect(saveDelta).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(saveDelta.mock.calls[1][1])).toContain("one two three")
  })
})
