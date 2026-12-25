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

describe("uploadBlob", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("refuses a HEIC the page cannot decode, with no request to a server", async () => {
    const { compressImage } = await import("@/lib/image-compression")
    vi.mocked(compressImage).mockRejectedValueOnce(new Error("no decoder"))
    window.__UNDERLEAF_LOCAL__ = {} as NonNullable<typeof window.__UNDERLEAF_LOCAL__>
    const mockFetch = vi.fn()
    vi.stubGlobal("fetch", mockFetch)
    try {
      const { uploadBlob } = await import("./upload-service")
      const file = new File(["heic-bytes"], "IMG_0001.HEIC", { type: "" })
      await expect(uploadBlob("key20", file, { compress: true })).rejects.toThrow(/HEIC/)
      expect(mockFetch).not.toHaveBeenCalled()
    } finally {
      delete window.__UNDERLEAF_LOCAL__
    }
  })

  it("passes non-HEIC files through conversion untouched", async () => {
    const { convertHeicToJpeg } = await import("./upload-service")
    const png = new File(["png"], "a.png", { type: "image/png" })
    await expect(convertHeicToJpeg(png)).resolves.toBe(png)
  })

  it("rejects HEIC that neither the browser nor a local server can decode", async () => {
    const { compressImage } = await import("@/lib/image-compression")
    vi.mocked(compressImage).mockRejectedValue(new Error("no decoder"))
    const mockFetch = vi.fn()
    vi.stubGlobal("fetch", mockFetch)

    const { uploadBlob, UploadError } = await import("./upload-service")
    const file = new File(["heic-bytes"], "photo.heic", { type: "image/heic" })

    const err = await uploadBlob("key19", file, { compress: true }).catch(e => e)
    expect(err).toBeInstanceOf(UploadError)
    expect((err as { status?: number }).status).toBe(415)
    expect((err as Error).message).toContain("can't be opened in your browser")
    expect(mockFetch).not.toHaveBeenCalled()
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
