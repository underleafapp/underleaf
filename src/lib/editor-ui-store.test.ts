import { describe, it, expect, vi, afterEach } from "vitest"
import { useEditorUIStore } from "./editor-ui-store"

describe("editor-ui-store", () => {
  it("initializes with an editor-first layout", () => {
    const s = useEditorUIStore.getState()
    expect(s.leftPanelWidth).toBeGreaterThan(0)
    expect(s.rightPanelWidth).toBeGreaterThan(0)
    expect(s.pinnedBlockTypes.length).toBeGreaterThan(0)
    expect(s.showBlockDock).toBe(false)
    expect(s.showPdfPreview).toBe(false)
    expect(s.leftSidebarTab).toBe("blocks")
    expect(s.rightPanelTab).toBe("preview")
    expect(s.rightSidebarOpen).toBe(true)
    expect(s.rightSidebarTab).toBe("preview")
    expect(s.centerTab).toBe("editor")
  })

  it("setLeftPanelWidth updates width", () => {
    useEditorUIStore.getState().setLeftPanelWidth(400)
    expect(useEditorUIStore.getState().leftPanelWidth).toBe(400)
  })

  it("setRightPanelWidth updates width", () => {
    useEditorUIStore.getState().setRightPanelWidth(600)
    expect(useEditorUIStore.getState().rightPanelWidth).toBe(600)
  })

  it("setPinnedBlockTypes replaces types", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["section", "code"])
    expect(useEditorUIStore.getState().pinnedBlockTypes).toEqual(["section", "code"])
  })

  it("togglePinnedType adds a new type", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["section"])
    const before = useEditorUIStore.getState().pinnedBlockTypes
    useEditorUIStore.getState().togglePinnedType("barchart")
    const after = useEditorUIStore.getState().pinnedBlockTypes
    expect(after.length).toBe(before.length + 1)
    expect(after).toContain("barchart")
  })

  it("togglePinnedType removes an existing type", () => {
    useEditorUIStore.getState().setPinnedBlockTypes(["section", "code"])
    useEditorUIStore.getState().togglePinnedType("section")
    expect(useEditorUIStore.getState().pinnedBlockTypes).not.toContain("section")
  })

  it("setShowBlockDock toggles visibility", () => {
    useEditorUIStore.getState().setShowBlockDock(false)
    expect(useEditorUIStore.getState().showBlockDock).toBe(false)
    useEditorUIStore.getState().setShowBlockDock(true)
    expect(useEditorUIStore.getState().showBlockDock).toBe(true)
  })

  it("keeps the legacy PDF-pane flag controllable only during route migration", () => {
    useEditorUIStore.getState().setShowPdfPreview(false)
    expect(useEditorUIStore.getState().showPdfPreview).toBe(false)
    useEditorUIStore.getState().setShowPdfPreview(true)
    expect(useEditorUIStore.getState().showPdfPreview).toBe(true)
  })

  it("setLeftSidebarTab updates tab", () => {
    useEditorUIStore.getState().setLeftSidebarTab("history")
    expect(useEditorUIStore.getState().leftSidebarTab).toBe("history")
  })

  it("setRightPanelTab updates tab", () => {
    useEditorUIStore.getState().setRightPanelTab("source")
    expect(useEditorUIStore.getState().rightPanelTab).toBe("source")
  })

  it("sets the right sidebar visibility and active surface", () => {
    useEditorUIStore.getState().setRightSidebarOpen(false)
    useEditorUIStore.getState().setRightSidebarTab("chat")
    expect(useEditorUIStore.getState().rightSidebarOpen).toBe(false)
    expect(useEditorUIStore.getState().rightSidebarTab).toBe("chat")
  })

  it("setCenterTab updates tab", () => {
    useEditorUIStore.getState().setCenterTab("agent")
    expect(useEditorUIStore.getState().centerTab).toBe("agent")
  })
})

describe("panel width recovery from corrupt storage", () => {
  afterEach(() => {
    localStorage.removeItem("panel-left-width")
    localStorage.removeItem("panel-right-width")
    localStorage.removeItem("editor-ui")
  })

  it("falls back to a finite default when the stored width is non-numeric", async () => {
    vi.resetModules()
    localStorage.removeItem("editor-ui")
    localStorage.setItem("panel-left-width", "not-a-number")
    const { useEditorUIStore: freshStore } = await import("./editor-ui-store")
    const width = freshStore.getState().leftPanelWidth
    expect(Number.isFinite(width)).toBe(true)
    expect(width).toBeGreaterThan(0)
  })
})
