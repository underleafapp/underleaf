import { beforeEach, describe, expect, it } from "vitest"

import { resetDocumentStore, useDocumentStore } from "./store"

describe("useDocumentStore", () => {
  beforeEach(() => {
    resetDocumentStore()
  })

  it("keeps editor content out of the document metadata store", () => {
    expect("blocks" in useDocumentStore.getState()).toBe(false)
    expect("content" in useDocumentStore.getState()).toBe(false)
  })

  it("tracks metadata and content dirtiness with one revision", () => {
    const initial = useDocumentStore.getState().globalRevision

    useDocumentStore.getState().setTitle("A new title")
    useDocumentStore.getState().touchContent()

    const dirty = useDocumentStore.getState()
    expect(dirty.globalRevision).toBe(initial + 2)
    expect(dirty.globalRevision).not.toBe(dirty.savedRevision)

    dirty.markSaved(dirty.globalRevision)
    expect(useDocumentStore.getState().savedRevision).toBe(dirty.globalRevision)
  })

  it("preserves the server version separately from local dirty state", () => {
    useDocumentStore.getState().setCloudVersion(12)
    useDocumentStore.getState().setTitle("Changed")

    expect(useDocumentStore.getState().cloudVersion).toBe(12)
    expect(useDocumentStore.getState().globalRevision).toBe(1)
    expect(useDocumentStore.getState().savedRevision).toBe(0)
  })
})
