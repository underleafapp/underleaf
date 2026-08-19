import { beforeEach, describe, expect, it, vi } from "vitest"
import { focusEditorBlock, navigateToEditorBlock, subscribeToEditorNavigation } from "./editor-navigation"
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

  it("can focus a newly selected block without changing selection or emitting navigation", async () => {
    const editor = document.createElement("div")
    editor.dataset.editorBlockId = "new"
    editor.scrollIntoView = vi.fn()
    document.body.append(editor)
    const listener = vi.fn()
    const unsubscribe = subscribeToEditorNavigation(listener)

    focusEditorBlock("new")

    await vi.waitFor(() => expect(editor).toHaveFocus())
    expect(listener).not.toHaveBeenCalled()
    expect(useDraftStore.getState().selectedId).toBeNull()
    unsubscribe()
    editor.remove()
  })

  it("focuses the primary editor inside a newly inserted block", async () => {
    const block = document.createElement("div")
    block.dataset.editorBlockId = "new-section"
    block.scrollIntoView = vi.fn()
    const heading = document.createElement("input")
    const bodyContainer = document.createElement("div")
    bodyContainer.dataset.editorPrimary = ""
    const body = document.createElement("div")
    body.setAttribute("contenteditable", "true")
    bodyContainer.append(body)
    block.append(heading, bodyContainer)
    document.body.append(block)

    focusEditorBlock("new-section")

    await vi.waitFor(() => expect(body).toHaveFocus())
    expect(heading).not.toHaveFocus()
    block.remove()
  })
})
