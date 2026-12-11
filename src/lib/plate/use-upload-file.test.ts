import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act, waitFor } from "@testing-library/react"
import { useUploadFile } from "./use-upload-file"
import * as uploadService from "@/lib/upload-service"
import type { UploadOptions, UploadResult } from "@/lib/upload-service"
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
    let resolveUpload: (val: UploadResult) => void
    const uploadPromise = new Promise<UploadResult>((resolve) => {
      resolveUpload = resolve
    })

    vi.spyOn(uploadService, "uploadWithRetry").mockImplementation(() => uploadPromise)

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
    let rejectUpload: (err: unknown) => void
    const uploadPromise = new Promise<UploadResult>((_, reject) => {
      rejectUpload = reject
    })

    vi.spyOn(uploadService, "uploadWithRetry").mockImplementation((_key, _file, options) => {
      options?.signal?.addEventListener("abort", () => {
        rejectUpload(new DOMException("Upload aborted", "AbortError"))
      })
      return uploadPromise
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

  it("ignores an old upload abort while a replacement upload is in progress", async () => {
    let rejectFirst!: (reason: unknown) => void
    let resolveSecond!: (result: UploadResult) => void
    let oldProgress: UploadOptions["onProgress"]
    const first = new Promise<UploadResult>((_, reject) => { rejectFirst = reject })
    const second = new Promise<UploadResult>((resolve) => { resolveSecond = resolve })
    vi.spyOn(uploadService, "uploadWithRetry")
      .mockImplementationOnce((_key, _file, options) => { oldProgress = options.onProgress; return first })
      .mockImplementationOnce(() => second)
    const { result } = renderHook(() => useUploadFile("test-key"))

    act(() => result.current.uploadFile(new File(["first"], "first.png", { type: "image/png" })))
    act(() => result.current.uploadFile(new File(["second"], "second.png", { type: "image/png" })))
    act(() => oldProgress?.(90))
    expect(result.current.progress).toBe(0)
    await act(async () => { rejectFirst(new DOMException("aborted", "AbortError")); await first.catch(() => undefined) })

    expect(result.current.isUploading).toBe(true)
    expect(result.current.uploadingFile?.name).toBe("second.png")

    await act(async () => {
      resolveSecond({ url: "/second", contentType: "image/png", key: "test-key" })
      await second
    })
    expect(result.current.uploadedFile?.url).toBe("/second")
  })

  it("does not expose upload service error details", async () => {
    vi.spyOn(uploadService, "uploadWithRetry").mockRejectedValueOnce(new uploadService.UploadError("internal /private/path", 500))
    const { result } = renderHook(() => useUploadFile("test-key"))
    act(() => result.current.uploadFile(new File(["image"], "test.png", { type: "image/png" })))

    await waitFor(() => expect(result.current.error).toBe("Image upload failed. Please try again."))
  })
})
