import { describe, it, expect, vi, afterEach } from "vitest"

vi.mock("@/lib/image-compression", async () => {
  const actual = await vi.importActual<typeof import("@/lib/image-compression")>("@/lib/image-compression")
  return {
    ...actual,
    compressImage: vi.fn(async (file: File) => file),
  }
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
    vi.useFakeTimers()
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
    const promise = uploadWithRetry("key2", file, { type: "draft-image" }, 2)

    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(2000)

    const result = await promise

    expect(result.url).toBe("/api/uploads/key2")
    expect(mockFetch).toHaveBeenCalledTimes(3)
    vi.useRealTimers()
  })

  it("throws after exhausting all retries", async () => {
    vi.useFakeTimers()
    const mockFetch = vi.fn().mockRejectedValue(new Error("Persistent error"))
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    const promise = uploadWithRetry("key3", file, { type: "draft-image" }, 1)
    const assertion = expect(promise).rejects.toThrow(UploadError)

    await vi.advanceTimersByTimeAsync(1000)

    await assertion
    expect(mockFetch).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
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

  it("does not retry on permanent 4xx status", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 415,
      json: () => Promise.resolve({ error: "Unsupported media type" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    await expect(
      uploadWithRetry("key415", file, { type: "draft-image" }, 2),
    ).rejects.toThrow("Unsupported media type")

    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("retries 429 responses up to maxRetries", async () => {
    vi.useFakeTimers()
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: () => Promise.resolve({ error: "Rate limit", retryAfter: 1 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: "/api/uploads/key429", contentType: "image/png", key: "key429" }),
      })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = uploadWithRetry("key429", file, { type: "draft-image" }, 2)

    await vi.advanceTimersByTimeAsync(1000)

    const result = await promise
    expect(result.url).toBe("/api/uploads/key429")
    expect(mockFetch).toHaveBeenCalledTimes(2)

    vi.useRealTimers()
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
  it("rejects a successful response with an incomplete upload envelope", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "/api/uploads/key-missing-type" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    await expect(uploadBlob("key-missing-type", file, { type: "draft-image" })).rejects.toThrow(UploadError)
  })

  it("wraps malformed successful JSON in UploadError", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError("unexpected end of JSON input")),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    const error = await uploadBlob("key-invalid-json", file, { type: "draft-image" }).catch((value: unknown) => value)
    expect(error).toBeInstanceOf(UploadError)
    expect(error).toMatchObject({ message: "Upload returned an invalid response" })
  })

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

  it("times out when the fetch never completes", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})))

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = uploadBlob("key15", file, { type: "draft-image", timeoutMs: 5000 })

    const assertion = promise.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(5000)

    const err: unknown = await assertion
    expect(err).toBeInstanceOf(UploadError)
    expect((err as Error).message).toContain("timed out")

    vi.useRealTimers()
  })

  it("times out are retried by uploadWithRetry", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", vi.fn()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: "/api/uploads/key16", contentType: "image/png", key: "key16" }),
      }))

    const { uploadWithRetry } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = uploadWithRetry("key16", file, { type: "draft-image", timeoutMs: 5000 }, 1)

    await vi.advanceTimersByTimeAsync(5000)
    await vi.advanceTimersByTimeAsync(1000)

    const result = await promise
    expect(result.url).toBe("/api/uploads/key16")

    vi.useRealTimers()
  })

  it("reports upload progress through onProgress via XHR", async () => {
    class FakeXHR {
      timeout = 0
      withCredentials = false
      status = 200
      responseText = JSON.stringify({ url: "/api/uploads/key17", contentType: "image/png", key: "key17" })
      upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      ontimeout: (() => void) | null = null
      open() {}
      setRequestHeader() {}
      send() {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 })
        this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 })
        this.onload?.()
      }
      getResponseHeader() { return "application/json" }
      abort() {}
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR)

    const { uploadBlob } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })
    const onProgress = vi.fn()
    const result = await uploadBlob("key17", file, { type: "chat-image", onProgress })

    expect(result.url).toBe("/api/uploads/key17")
    expect(onProgress).toHaveBeenNthCalledWith(1, 50)
    expect(onProgress).toHaveBeenNthCalledWith(2, 100)
  })

  it("rejects an XHR status 0 instead of leaving the upload pending", async () => {
    class FailedXHR {
      timeout = 0
      withCredentials = false
      status = 0
      statusText = ""
      responseText = ""
      upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      ontimeout: (() => void) | null = null
      open() {}
      setRequestHeader() {}
      send() {
        this.onload?.()
      }
      getResponseHeader() { return null }
      abort() {}
    }
    vi.stubGlobal("XMLHttpRequest", FailedXHR)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["data"], "test.png", { type: "image/png" })

    await expect(uploadBlob("key-xhr-status-0", file, { type: "chat-image", onProgress: vi.fn() }))
      .rejects.toBeInstanceOf(UploadError)
  })

  it("transcodes decodable HEIC to JPEG before uploading", async () => {
    const { compressImage } = await import("@/lib/image-compression")
    vi.mocked(compressImage).mockResolvedValueOnce(
      new File(["jpg-data"], "photo.jpg", { type: "image/jpeg" }),
    )
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ url: "/api/uploads/key18", contentType: "image/jpeg", key: "key18" }),
    })
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob } = await import("./upload-service")
    const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" })
    const result = await uploadBlob("key18", file, { type: "chat-image", compress: true })

    expect(result.contentType).toBe("image/jpeg")
    expect(compressImage).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ format: "image/jpeg", strict: true, keepWhenLarger: true }),
    )
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [, req] = mockFetch.mock.calls[0]
    expect(req.headers["Content-Type"]).toBe("image/jpeg")
    expect(req.headers["x-filename"]).toBe("photo.jpg")
  })

  it("converts HEIC on the local server when the browser cannot decode it", async () => {
    const { compressImage } = await import("@/lib/image-compression")
    vi.mocked(compressImage).mockRejectedValueOnce(new Error("no decoder"))
    window.__UNDERLEAF_LOCAL__ = {} as NonNullable<typeof window.__UNDERLEAF_LOCAL__>
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, blob: () => Promise.resolve(new Blob(["jpg"], { type: "image/jpeg" })) })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: "/api/uploads/key20", contentType: "image/jpeg", key: "key20" }),
      })
    vi.stubGlobal("fetch", mockFetch)
    try {
      const { uploadBlob } = await import("./upload-service")
      const file = new File(["heic-bytes"], "IMG_0001.HEIC", { type: "" })
      const result = await uploadBlob("key20", file, { type: "draft-image", compress: true })

      expect(result.contentType).toBe("image/jpeg")
      const [convertUrl, convertReq] = mockFetch.mock.calls[0]
      expect(convertUrl).toContain("/api/local/convert-image")
      expect(convertReq.method).toBe("POST")
      expect(convertReq.headers["Content-Type"]).toBe("image/heic")
      const [, uploadReq] = mockFetch.mock.calls[1]
      expect(uploadReq.headers["Content-Type"]).toBe("image/jpeg")
      expect(uploadReq.headers["x-filename"]).toBe("IMG_0001.jpg")
    } finally {
      delete window.__UNDERLEAF_LOCAL__
    }
  })

  it("passes non-HEIC files through conversion untouched", async () => {
    const { convertHeicToJpeg } = await import("./upload-service")
    const png = new File(["png"], "a.png", { type: "image/png" })
    await expect(convertHeicToJpeg(png)).resolves.toBe(png)
  })

  it("rejects HEIC that neither the browser nor a local server can decode, without retrying", async () => {
    const { compressImage } = await import("@/lib/image-compression")
    vi.mocked(compressImage).mockRejectedValue(new Error("no decoder"))
    const mockFetch = vi.fn()
    vi.stubGlobal("fetch", mockFetch)

    const { uploadWithRetry, UploadError } = await import("./upload-service")
    const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" })

    const err = await uploadWithRetry("key19", file, { type: "chat-image", compress: true }, 2).catch(e => e)
    expect(err).toBeInstanceOf(UploadError)
    expect((err as { status?: number }).status).toBe(415)
    expect((err as Error).message).toContain("can't be opened in your browser")
    expect(mockFetch).not.toHaveBeenCalled()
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
    expect(req.headers["x-user-id"]).toBeUndefined()
  })
})

describe("getUploadUrl", () => {
  it("generates a key-based URL with no query params", async () => {
    const { getUploadUrl } = await import("./upload-service")
    const url = getUploadUrl("key11")
    expect(url).toContain("/api/uploads/key11")
    expect(url).not.toContain("?")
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
