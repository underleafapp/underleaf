import { describe, expect, it } from "vitest"
import { blockPageLabel, blockPagesStore, setBlockPages, setPageLabel } from "./block-pages-store"

describe("block pages store", () => {
  it("keeps one store per editor and labels pages with the document's rule", () => {
    const editor = {}
    const other = {}
    setBlockPages(editor, new Map([["a", 1], ["b", 3]]))
    setPageLabel(editor, (physical) => (physical > 1 ? String(physical - 1) : ""))
    const state = blockPagesStore(editor).getState()
    expect(blockPageLabel(state, "a")).toBe("")
    expect(blockPageLabel(state, "b")).toBe("2")
    expect(blockPageLabel(state, "missing")).toBeUndefined()
    expect(blockPagesStore(other).getState().pages.size).toBe(0)
  })

  it("does not notify when the pages are unchanged", () => {
    const editor = {}
    setBlockPages(editor, new Map([["a", 1]]))
    let calls = 0
    blockPagesStore(editor).subscribe(() => { calls += 1 })
    setBlockPages(editor, new Map([["a", 1]]))
    expect(calls).toBe(0)
    setBlockPages(editor, new Map([["a", 2]]))
    expect(calls).toBe(1)
  })
})
