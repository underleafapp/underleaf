import { describe, it, expect, beforeEach } from "vitest"
import { useUploadStore, hasUploadingImages } from "./upload-store"

beforeEach(() => {
  useUploadStore.setState({ uploads: {} })
})

describe("useUploadStore", () => {

  it("setProgress updates progress and sets status to uploading", () => {
    useUploadStore.getState().setStatus("block-1", "pending")
    useUploadStore.getState().setProgress("block-1", 50)
    const state = useUploadStore.getState().uploads["block-1"]
    expect(state.progress).toBe(50)
    expect(state.status).toBe("uploading")
  })

  it("setStatus updates status and optional error", () => {
    useUploadStore.getState().setStatus("block-2", "done")
    expect(useUploadStore.getState().uploads["block-2"].status).toBe("done")

    useUploadStore.getState().setStatus("block-2", "error", "Upload failed")
    expect(useUploadStore.getState().uploads["block-2"].status).toBe("error")
    expect(useUploadStore.getState().uploads["block-2"].error).toBe("Upload failed")
  })

  it("removeUpload removes a single upload", () => {
    useUploadStore.getState().setStatus("block-1", "done")
    useUploadStore.getState().setStatus("block-2", "uploading")
    useUploadStore.getState().removeUpload("block-1")
    expect(useUploadStore.getState().uploads["block-1"]).toBeUndefined()
    expect(useUploadStore.getState().uploads["block-2"]).toBeDefined()
  })
})

describe("hasUploadingImages", () => {
  it("returns false for empty uploads", () => {
    expect(hasUploadingImages({})).toBe(false)
  })

  it("returns true for pending upload", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", progress: 0, status: "pending" },
    })).toBe(true)
  })

  it("returns true for uploading", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", progress: 50, status: "uploading" },
    })).toBe(true)
  })

  it("returns true for compressing", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", progress: 0, status: "compressing" },
    })).toBe(true)
  })

  it("returns false when all done", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", progress: 100, status: "done" },
      b2: { blockId: "b2", progress: 0, status: "error" },
    })).toBe(false)
  })
})
