import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createPlateEditor, ParagraphPlugin } from "platejs/react"
import { BlockSelectionPlugin } from "@platejs/selection/react"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"
import { EDITOR_ACTIONS } from "@/editor/action-registry"
import { PLATFORM_COMMAND_IDS } from "@/features/commands/command-bus"
import { RENDERER_MENU_ACTION_EVENT } from "@/features/commands/menu-adapter"
import { useEditorPlatformCommands } from "./use-editor-platform-commands"

afterEach(resetDocumentStore)

describe("platform commands on unavailable documents", () => {
  it.each(["trashed", "deleted"] as const)("preserves %s content through shortcuts and menu actions while allowing export", availability => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin, BlockSelectionPlugin], value: [
      { id: "first", type: "p", children: [{ text: "Preserved first block" }] },
      { id: "second", type: "p", children: [{ text: "Preserved second block" }] },
    ] })
    editor.getApi(BlockSelectionPlugin).blockSelection.set("second")
    const baseline = structuredClone(editor.children)
    const undo = vi.spyOn(editor, "undo")
    const redo = vi.spyOn(editor, "redo")
    const saveNow = vi.fn().mockResolvedValue(true)
    const setExportOpen = vi.fn()
    const { result, unmount } = renderHook(() => useEditorPlatformCommands({
      editor, saveNow, setExportOpen, setVersionHistoryOpen: vi.fn(), showWorkspaceView: vi.fn(), setShowBlocksNav: vi.fn(), toggleLeftPanel: vi.fn(),
    }))
    act(() => useDocumentStore.getState().setRemoteAvailability(availability))
    act(() => {
      result.current.execute(EDITOR_ACTIONS.duplicateBlocks.id)
      result.current.execute(EDITOR_ACTIONS.moveBlockUp.id)
      result.current.execute(EDITOR_ACTIONS.moveBlockDown.id)
      window.dispatchEvent(new CustomEvent(RENDERER_MENU_ACTION_EVENT, { detail: "save" }))
      window.dispatchEvent(new CustomEvent(RENDERER_MENU_ACTION_EVENT, { detail: "undo" }))
      window.dispatchEvent(new CustomEvent(RENDERER_MENU_ACTION_EVENT, { detail: "redo" }))
      result.current.execute(PLATFORM_COMMAND_IDS.exportPdf)
    })
    expect(editor.children).toEqual(baseline)
    expect(saveNow).not.toHaveBeenCalled()
    expect(undo).not.toHaveBeenCalled()
    expect(redo).not.toHaveBeenCalled()
    expect(setExportOpen).toHaveBeenCalledWith(true)
    unmount()
  })
})

describe("version history command", () => {
  it("opens version history from the desktop menu action and the canonical command", () => {
    const editor = createPlateEditor({ plugins: [ParagraphPlugin], value: [{ id: "a", type: "p", children: [{ text: "x" }] }] })
    const setVersionHistoryOpen = vi.fn()
    const { result, unmount } = renderHook(() => useEditorPlatformCommands({
      editor, saveNow: vi.fn(), setExportOpen: vi.fn(), setVersionHistoryOpen, showWorkspaceView: vi.fn(), setShowBlocksNav: vi.fn(), toggleLeftPanel: vi.fn(),
    }))
    act(() => { window.dispatchEvent(new CustomEvent(RENDERER_MENU_ACTION_EVENT, { detail: "version-history" })) })
    expect(setVersionHistoryOpen).toHaveBeenCalledWith(true)
    setVersionHistoryOpen.mockClear()
    act(() => { result.current.execute(PLATFORM_COMMAND_IDS.versionHistory) })
    expect(setVersionHistoryOpen).toHaveBeenCalledWith(true)
    unmount()
  })
})
