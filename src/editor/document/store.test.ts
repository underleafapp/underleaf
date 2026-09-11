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

  it("exercises the complete metadata action boundary", () => {
    const actions = useDocumentStore.getState()

    actions.setIsLoaded(true)
    actions.setErrorReason("offline")
    actions.setDocumentIdentity("doc-1", "2026-01-01T00:00:00.000Z")
    actions.setFilePath("/Documents/doc.underleaf")
    actions.setPublishing({ fontFamily: "Inter" })
    actions.setPublishing((previous) => ({ ...previous, fontSize: 12 }))
    actions.setVariables([{ key: "author", value: "Ada" }])
    actions.setSaveStatus("saving")
    actions.touchContent()
    actions.setMutationLocked(true)
    actions.bumpSnapshotRevision()
    actions.markSaved()

    expect(useDocumentStore.getState()).toMatchObject({
      isLoaded: true,
      errorReason: "offline",
      id: "doc-1",
      filePath: "/Documents/doc.underleaf",
      publishing: { fontFamily: "Inter", fontSize: 12 },
      variables: [{ key: "author", value: "Ada" }],
      saveStatus: "saved",
      isMutationLocked: true,
      snapshotRevision: 1,
    })
  })
})
