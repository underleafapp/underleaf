import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { useUploadFile } from "./use-upload-file"
import * as uploadService from "@/lib/upload-service"
import { useUploadStore } from "@/lib/upload-store"

describe("useUploadFile", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useUploadStore.setState({ uploads: {} })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("handles upload lifecycle correctly", async () => {
    let resolveUpload: (val: any) => void
    const uploadPromise = new Promise((resolve) => {
      resolveUpload = resolve
    })

    vi.spyOn(uploadService, "uploadWithRetry").mockImplementation(() => uploadPromise as any)

    const file = new File(["test data"], "test.png", { type: "image/png" })
    const { result } = renderHook(() => useUploadFile("test-key"))

    expect(result.current.isUploading).toBe(false)
    expect(result.current.progress).toBe(0)

    act(() => {
      result.current.uploadFile(file)
    })

    expect(result.current.isUploading).toBe(true)
    expect(result.current.uploadingFile).toBe(file)
    expect(result.current.progress).toBe(0)

    await act(async () => {
      resolveUpload!({
        url: "/api/uploads/test-key",
        contentType: "image/png",
        key: "test-key",
      })
      await uploadPromise
    })

    expect(result.current.isUploading).toBe(false)
    expect(result.current.progress).toBe(100)
    expect(result.current.uploadedFile?.url).toBe("/api/uploads/test-key")
  })

  it("handles abort without getting stuck in uploading state", async () => {
    let rejectUpload: (err: any) => void
    const uploadPromise = new Promise((_, reject) => {
      rejectUpload = reject
    })

    vi.spyOn(uploadService, "uploadWithRetry").mockImplementation((_key, _file, options) => {
      options?.signal?.addEventListener("abort", () => {
        rejectUpload(new DOMException("Upload aborted", "AbortError"))
      })
      return uploadPromise as any
    })

    const file = new File(["test data"], "test.png", { type: "image/png" })
    const { result } = renderHook(() => useUploadFile("test-key"))

    act(() => {
      result.current.uploadFile(file)
    })

    expect(result.current.isUploading).toBe(true)

    // Trigger another upload, which aborts the first
    const file2 = new File(["test data 2"], "test2.png", { type: "image/png" })
    act(() => {
      result.current.uploadFile(file2)
    })

    // Allow promise rejection to flush
    await act(async () => {
      try {
        await uploadPromise
      } catch {}
    })

    // The active upload should be for file2
    expect(result.current.uploadingFile).toBe(file2)
  })

  it("rejects non-image files with error toast", () => {
    const file = new File(["not an image"], "document.pdf", { type: "application/pdf" })
    const { result } = renderHook(() => useUploadFile("test-key"))

    act(() => {
      result.current.uploadFile(file)
    })

    expect(result.current.isUploading).toBe(false)
    expect(result.current.error).toBe("Only image files are supported here.")
  })
})
