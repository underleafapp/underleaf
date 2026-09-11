import { describe, expect, it, vi } from "vitest"
import { createRecentsStore } from "./recents.ts"

describe("recents store", () => {
  it("recovers malformed data, deduplicates, and caps entries", () => {
    let stored = "{bad"
    const store = createRecentsStore(
      { read: () => stored, write: (value) => { stored = value } },
      { maxEntries: 2, resolve: (value) => value.toLowerCase() },
    )
    store.push("A")
    store.push("B")
    store.push("a")
    expect(store.list()).toEqual(["a", "b"])
    expect(JSON.parse(stored)).toEqual(["a", "b"])
  })

  it("clears native and persisted entries", () => {
    const write = vi.fn()
    const clearRecentDocuments = vi.fn()
    const store = createRecentsStore({
      read: () => JSON.stringify(["a"]),
      write,
      clearRecentDocuments,
    })
    store.clear()
    expect(store.list()).toEqual([])
    expect(clearRecentDocuments).toHaveBeenCalledOnce()
    expect(write).toHaveBeenCalledWith("[]")
  })
})
