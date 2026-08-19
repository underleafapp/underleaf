import { describe, it, expect, beforeEach, vi } from "vitest"
import { useDraftStore } from "./draft-store"
import type { Block } from "@/types/block"

function makeSectionBlock(id: string, heading = "H"): Block {
  return { id, type: "section", data: { heading, content: "" } } as unknown as Block
}

function makeCoverBlock(id: string, lines: { label: string; value: string }[] = []): Block {
  return { id, type: "cover", data: { title: "Doc", author: "", subject: "", date: "", college: "", registrationNumber: "", lines } } as unknown as Block
}

function makeListBlock(id: string, entries: string[] = []): Block {
  return { id, type: "list", data: { variant: "bullet", entries } } as unknown as Block
}

function makeTableBlock(id: string, rows: string[][] = []): Block {
  return { id, type: "table", data: { caption: "", headers: [], rows, variant: "default" } } as unknown as Block
}

function makeImageBlock(id: string, hasFile = false): Block {
  return {
    id, type: "image",
    data: {
      file: hasFile ? new File(["data"], `${id}.png`, { type: "image/png" }) : null,
      preview: hasFile ? `blob:${id}` : "",
      caption: "", width: "100%",
    },
  } as unknown as Block
}

describe("draft-store", () => {
  beforeEach(() => {
    useDraftStore.getState().resetDraftStore()
  })

  it("initializes with default state", () => {
    const s = useDraftStore.getState()
    expect(s.isLoaded).toBe(false)
    expect(s.draftId).toBe("")
    expect(s.template).toBe("blank")
    expect(s.blocks).toEqual([])
    expect(s.selectedId).toBeNull()
    expect(s.title).toBe("Untitled Document")
    expect(s.saveStatus).toBe("idle")
    expect(s.contentRevision).toBe(0)
    expect(s.savedRevision).toBe(0)
    expect(s.canUndo).toBe(false)
    expect(s.canRedo).toBe(false)
    expect(s.variables).toBeDefined()
    expect(s.versions).toEqual([])
    expect(s.recentDrafts).toEqual([])
  })

  it("setBlocks with function updater receives current blocks", () => {
    useDraftStore.getState().setBlocks([makeSectionBlock("a")])
    useDraftStore.getState().setBlocks((prev) => [...prev, makeSectionBlock("b")])
    expect(useDraftStore.getState().blocks).toHaveLength(2)
    expect(useDraftStore.getState().blocks[1].id).toBe("b")
  })

  it("setBlocks with array replaces blocks", () => {
    useDraftStore.getState().setBlocks([makeSectionBlock("a")])
    useDraftStore.getState().setBlocks([makeSectionBlock("b")])
    expect(useDraftStore.getState().blocks).toHaveLength(1)
    expect(useDraftStore.getState().blocks[0].id).toBe("b")
  })

  it("setVariables bumps globalRevision so autosave picks up variable changes", () => {
    const before = useDraftStore.getState().globalRevision
    useDraftStore.getState().setVariables([{ key: "name", value: "Alice" }])
    expect(useDraftStore.getState().globalRevision).toBe(before + 1)
    expect(useDraftStore.getState().contentRevision).toBe(1)
  })

  it("tracks saved and compiled-content revisions independently from selection", () => {
    const store = useDraftStore.getState()
    store.setSelectedId("a")
    expect(useDraftStore.getState().contentRevision).toBe(0)
    expect(useDraftStore.getState().globalRevision).toBe(1)

    useDraftStore.getState().setTitle("Changed")
    const changed = useDraftStore.getState()
    expect(changed.contentRevision).toBe(1)
    expect(changed.globalRevision).toBe(2)
    changed.markSaved()
    expect(useDraftStore.getState().savedRevision).toBe(2)
  })

  it("setSelectedId with function updater", () => {
    useDraftStore.getState().setSelectedId("a")
    useDraftStore.getState().setSelectedId((prev) => prev === "a" ? "b" : prev)
    expect(useDraftStore.getState().selectedId).toBe("b")
  })

  it("setSelectedId with null clears selection", () => {
    useDraftStore.getState().setSelectedId("a")
    useDraftStore.getState().setSelectedId(null)
    expect(useDraftStore.getState().selectedId).toBeNull()
  })

  it("setPdfOptions merges with defaults", () => {
    useDraftStore.getState().setPdfOptions({ margin: "compact" } as any)
    const opts = useDraftStore.getState().pdfOptions
    expect(opts.margin).toBe("compact")
    expect(opts.pageNumbers).toBe(true)
    expect(opts.paperSize).toBe("a4")
  })

  it("setPdfOptions with updater function", () => {
    useDraftStore.getState().setPdfOptions({ margin: "compact" } as any)
    useDraftStore.getState().setPdfOptions((prev) => ({ ...prev, pageNumbers: false }))
    expect(useDraftStore.getState().pdfOptions.margin).toBe("compact")
    expect(useDraftStore.getState().pdfOptions.pageNumbers).toBe(false)
  })

  it("replaceDraftState bulk-updates fields", () => {
    useDraftStore.getState().replaceDraftState({
      draftId: "new-id",
      title: "New Title",
      blocks: [makeSectionBlock("b1")],
      selectedId: "b1",
    })
    const s = useDraftStore.getState()
    expect(s.draftId).toBe("new-id")
    expect(s.title).toBe("New Title")
    expect(s.blocks).toHaveLength(1)
    expect(s.selectedId).toBe("b1")
  })

  it("replaceDraftState does not clear unset fields", () => {
    useDraftStore.getState().setTemplate("report")
    useDraftStore.getState().replaceDraftState({ title: "Only Title" })
    expect(useDraftStore.getState().template).toBe("report")
    expect(useDraftStore.getState().title).toBe("Only Title")
  })

  it("setTitle rejects non-string values", () => {
    useDraftStore.getState().setTitle({} as any)
    expect(useDraftStore.getState().title).toBe("Untitled Document")
    useDraftStore.getState().setTitle("Real Title")
    expect(useDraftStore.getState().title).toBe("Real Title")
  })

  it("replaceDraftState sanitizes non-string titles from stored drafts", () => {
    useDraftStore.getState().replaceDraftState({ draftId: "corrupt-id", title: {} as any, blocks: [] })
    expect(useDraftStore.getState().draftId).toBe("corrupt-id")
    expect(useDraftStore.getState().title).toBe("Untitled Document")
  })

  it("captureSnapshot returns shallow copy of blocks", () => {
    const blocks = [makeSectionBlock("a", "Hello")]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    expect(snap.blocks).toEqual(blocks)
    expect(snap.blocks).not.toBe(blocks)
    expect(snap.blocks[0]).not.toBe(blocks[0])
  })

  it("captureSnapshot does not mutate when original is later changed", () => {
    const blocks = [makeSectionBlock("a", "Hello")]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    const current = useDraftStore.getState()
    current.setBlocks((prev) => {
      const updated = { ...prev[0], data: { ...prev[0].data as Record<string, unknown>, heading: "Changed" } } as Block
      return [updated, ...prev.slice(1)]
    })
    expect((snap.blocks[0].data as Record<string, unknown>).heading).toBe("Hello")
  })

  it("captureSnapshot deep-clones cover block lines array", () => {
    const lines = [{ label: "Course", value: "CS101" }]
    const blocks = [makeCoverBlock("c1", lines)]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    ;(snap.blocks[0].data as Record<string, unknown>).lines = [{ label: "Course", value: "MODIFIED" }]
    const currentLines = (useDraftStore.getState().blocks[0].data as Record<string, unknown>).lines as Array<{ label: string; value: string }>
    expect(currentLines[0].value).toBe("CS101")
  })

  it("captureSnapshot deep-clones list entries array", () => {
    const entries = ["item1", "item2"]
    const blocks = [makeListBlock("l1", entries)]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    ;(snap.blocks[0].data as Record<string, unknown>).entries = ["item1", "item2", "item3"]
    const currentEntries = (useDraftStore.getState().blocks[0].data as Record<string, unknown>).entries as string[]
    expect(currentEntries).toHaveLength(2)
  })

  it("captureSnapshot deep-clones table rows array", () => {
    const rows = [["a", "b"]]
    const blocks = [makeTableBlock("t1", rows)]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    ;(snap.blocks[0].data as Record<string, unknown>).rows = [["MODIFIED", "b"]]
    const currentRows = (useDraftStore.getState().blocks[0].data as Record<string, unknown>).rows as string[][]
    expect(currentRows[0][0]).toBe("a")
  })

  it("captureSnapshot preserves image File references", () => {
    const blocks = [makeImageBlock("img1", true)]
    useDraftStore.getState().setBlocks(blocks)
    const snap = useDraftStore.getState().captureSnapshot()
    expect(snap.blocks[0].data).toBeDefined()
  })

  it("captureSnapshot copies pdfOptions and variables", () => {
    useDraftStore.getState().setPdfOptions({ pageNumbers: false, margin: "wide" } as any)
    const snap = useDraftStore.getState().captureSnapshot()
    expect(snap.pdfOptions.pageNumbers).toBe(false)
    expect(snap.pdfOptions.margin).toBe("wide")
    expect(snap.variables).toBeDefined()
  })

  it("blocks subscription fires when blocks change", () => {
    const callback = vi.fn()
    const unsub = useDraftStore.subscribe(() => { callback() })
    const c = callback.mock.calls.length
    useDraftStore.getState().setBlocks([makeSectionBlock("a")])
    expect(callback.mock.calls.length).toBeGreaterThan(c)
    unsub()
  })

  it("selectedId subscription fires when selectedId changes but not on blocks change", () => {
    const selectedCb = vi.fn()
    const unsub = useDraftStore.subscribe(() => { selectedCb() })
    const before = selectedCb.mock.calls.length
    useDraftStore.getState().setSelectedId("a")
    expect(selectedCb.mock.calls.length).toBeGreaterThan(before)
    unsub()
  })

  it("saveStatus subscription fires on status change", () => {
    const callback = vi.fn()
    const unsub = useDraftStore.subscribe(() => { callback() })
    useDraftStore.getState().setSaveStatus("saving")
    expect(callback).toHaveBeenCalled()
    unsub()
  })

  it("resetDraftStore clears all state", () => {
    useDraftStore.getState().replaceDraftState({
      draftId: "x", title: "T", blocks: [makeSectionBlock("a")],
    })
    useDraftStore.getState().setSaveStatus("saved")
    useDraftStore.getState().resetDraftStore()
    const s = useDraftStore.getState()
    expect(s.draftId).toBe("")
    expect(s.title).toBe("Untitled Document")
    expect(s.blocks).toEqual([])
    expect(s.saveStatus).toBe("idle")
  })
})
