import { beforeEach, describe, expect, it, vi } from "vitest"
import { navigateToEditorBlock, subscribeToEditorNavigation } from "./editor-navigation"
import { useDraftStore } from "./draft-store"

describe("editor navigation", () => {
  beforeEach(() => {
    useDraftStore.getState().resetDraftStore()
  })

  it("notifies the editor tab and focuses only the explicit editor target", async () => {
    const sidebar = document.createElement("div")
    sidebar.dataset.blockId = "target"
    sidebar.scrollIntoView = vi.fn()
    const editor = document.createElement("div")
    editor.dataset.editorBlockId = "target"
    editor.scrollIntoView = vi.fn()
    document.body.append(sidebar, editor)
    const listener = vi.fn()
    const unsubscribe = subscribeToEditorNavigation(listener)

    navigateToEditorBlock("target")

    expect(listener).toHaveBeenCalledWith("target")
    expect(useDraftStore.getState().selectedId).toBe("target")
    await vi.waitFor(() => expect(editor.scrollIntoView).toHaveBeenCalled())
    expect(editor).toHaveFocus()
    expect(sidebar.scrollIntoView).not.toHaveBeenCalled()

    unsubscribe()
    sidebar.remove()
    editor.remove()
  })

  it("ignores malformed navigation events and unsubscribes cleanly", () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToEditorNavigation(listener)
    window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId: 12 } }))
    unsubscribe()
    window.dispatchEvent(new CustomEvent("underleaf:navigate-block", { detail: { blockId: "late" } }))
    expect(listener).not.toHaveBeenCalled()
  })
})
