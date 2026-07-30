import { describe, it, expect, beforeEach } from "vitest"
import { useUploadStore, hasUploadingImages } from "./upload-store"

beforeEach(() => {
  useUploadStore.setState({ uploads: {} })
})

describe("useUploadStore", () => {
  it("starts with empty uploads", () => {
    expect(useUploadStore.getState().uploads).toEqual({})
  })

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

  it("clearCompleted removes only done and error items", () => {
    useUploadStore.getState().setStatus("b1", "done")
    useUploadStore.getState().setStatus("b2", "error")
    useUploadStore.getState().setStatus("b3", "uploading")
    useUploadStore.getState().setStatus("b4", "pending")
    useUploadStore.getState().setStatus("b5", "compressing")
    useUploadStore.getState().clearCompleted()
    const remaining = useUploadStore.getState().uploads
    expect(remaining["b1"]).toBeUndefined()
    expect(remaining["b2"]).toBeUndefined()
    expect(remaining["b3"]).toBeDefined()
    expect(remaining["b4"]).toBeDefined()
    expect(remaining["b5"]).toBeUndefined()
  })
})

describe("hasUploadingImages", () => {
  it("returns false for empty uploads", () => {
    expect(hasUploadingImages({})).toBe(false)
  })

  it("returns true for pending upload", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", type: "draft-image", progress: 0, status: "pending" },
    })).toBe(true)
  })

  it("returns true for uploading", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", type: "draft-image", progress: 50, status: "uploading" },
    })).toBe(true)
  })

  it("returns true for compressing", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", type: "draft-image", progress: 0, status: "compressing" },
    })).toBe(true)
  })

  it("returns false when all done", () => {
    expect(hasUploadingImages({
      b1: { blockId: "b1", type: "draft-image", progress: 100, status: "done" },
      b2: { blockId: "b2", type: "draft-image", progress: 0, status: "error" },
    })).toBe(false)
  })
})
