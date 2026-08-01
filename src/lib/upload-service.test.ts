import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { useAuthStore } from "@/lib/auth-store"

vi.mock("heic2any", () => ({
  default: () => Promise.resolve(new Blob(["converted-png"], { type: "image/png" })),
}))

beforeEach(() => {
  useAuthStore.setState({ effectiveUserId: "test-user-id" })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("uploadWithRetry", () => {
  it("succeeds on first attempt", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "/api/uploads/key1", contentType: "image/png", key: "key1" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const result = await uploadWithRetry("key1", file, { type: "draft-image" })

    expect(result.url).toBe("/api/uploads/key1")
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("retries on failure up to maxRetries", async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: "/api/uploads/key2", contentType: "image/png", key: "key2" }),
      })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const result = await uploadWithRetry("key2", file, { type: "draft-image" }, 2)

    expect(result.url).toBe("/api/uploads/key2")
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })

  it("throws after exhausting all retries", async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error("Persistent error"))
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    await expect(
      uploadWithRetry("key3", file, { type: "draft-image" }, 1),
    ).rejects.toThrow(UploadError)

    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it("does not retry on AbortError", async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "draft-image" })

    await expect(
      uploadWithRetry("key4", file, { type: "draft-image" }, 2),
    ).rejects.toThrow(DOMException)

    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("retries with exponential backoff (1s, 2s)", async () => {
    vi.useFakeTimers()
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error("Fail 1"))
      .mockRejectedValueOnce(new Error("Fail 2"))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: "/api/uploads/key5", contentType: "image/png", key: "key5" }),
      })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = uploadWithRetry("key5", file, { type: "draft-image" }, 2)

    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(2000)

    const result = await promise
    expect(result.url).toBe("/api/uploads/key5")
    expect(mockFetch).toHaveBeenCalledTimes(3)

    vi.useRealTimers()
  })
})

describe("uploadBlob", () => {
  it("throws UploadError on non-ok response with error body", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 413,
      json: () => Promise.resolve({ error: "File too large" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    const err = await uploadBlob("key6", file, { type: "draft-image" }).catch(e => e)
    expect(err).toBeInstanceOf(UploadError)
    expect(err.message).toContain("File too large")
    expect(err.status).toBe(413)
  })

  it("throws UploadError when response has no url field", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({}),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    const err = await uploadBlob("key7", file, { type: "draft-image" }).catch(e => e)
    expect(err).toBeInstanceOf(UploadError)
    expect(err.message).toContain("no URL returned")
  })

  it("handles aborted signal", async () => {
    const controller = new AbortController()
    controller.abort()

    const { uploadBlob } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    await expect(
      uploadBlob("key8", file, { type: "draft-image", signal: controller.signal }),
    ).rejects.toThrow()
  })

  it("handles network error during upload", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")))

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    const err = await uploadBlob("key9", file, { type: "draft-image" }).catch(e => e)
    expect(err).toBeInstanceOf(UploadError)
    expect(err.message).toContain("Network error")
  })

  it("converts HEIC files to PNG before uploading", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "/api/uploads/key13", contentType: "image/png", key: "key13" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob } = await import("./upload-service")
    const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" })
    const result = await uploadBlob("key13", file, { type: "chat-image" })

    expect(result.contentType).toBe("image/png")
    const [, req] = mockFetch.mock.calls[0]
    expect(req.headers["Content-Type"]).toBe("image/png")
    expect(req.headers["x-filename"]).toBe("photo.png")
  })

  it("builds correct headers with draftId", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "/api/uploads/key10", contentType: "image/png", key: "key10" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    await uploadBlob("key10", file, { type: "draft-image", draftId: "draft-42" })

    const [, req] = mockFetch.mock.calls[0]
    expect(req.headers["x-draft-id"]).toBe("draft-42")
    expect(req.headers["x-upload-type"]).toBe("draft-image")
    expect(req.headers["x-user-id"]).toBe("test-user-id")
  })
})

describe("getUploadUrl", () => {
  it("generates URL with type param", async () => {
    const { getUploadUrl } = await import("./upload-service")
    const url = getUploadUrl("key11", "chat-image")
    expect(url).toContain("/api/uploads/key11")
    expect(url).toContain("type=chat-image")
  })

  it("includes draftId and uid for draft-image type", async () => {
    const { getUploadUrl } = await import("./upload-service")
    const url = getUploadUrl("key12", "draft-image", "draft-99")
    expect(url).toContain("draftId=draft-99")
    expect(url).toContain("uid=test-user-id")
  })
})

describe("UploadError", () => {
  it("has correct name and message", async () => {
    const { UploadError } = await import("./upload-service")
    const err = new UploadError("test error", 500, new Error("cause"))
    expect(err.name).toBe("UploadError")
    expect(err.message).toBe("test error")
    expect(err.status).toBe(500)
    expect(err.cause).toBeInstanceOf(Error)
  })

  it("works without status or cause", async () => {
    const { UploadError } = await import("./upload-service")
    const err = new UploadError("simple")
    expect(err.status).toBeUndefined()
    expect(err.cause).toBeUndefined()
  })
})
