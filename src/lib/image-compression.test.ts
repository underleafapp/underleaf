import { describe, it, expect, vi, beforeEach } from "vitest"
import { compressImage, isCropSupported, isHeicFile } from "./image-compression"

const mockCompress = vi.hoisted(() => vi.fn())
vi.mock("browser-image-compression", () => ({
  default: mockCompress,
}))

beforeEach(() => {
  mockCompress.mockReset()
})

describe("isHeicFile", () => {
  it("detects HEIC/HEIF by mime type", () => {
    expect(isHeicFile(new File(["x"], "photo", { type: "image/heic" }))).toBe(true)
    expect(isHeicFile(new File(["x"], "photo", { type: "image/heif" }))).toBe(true)
  })

  it("detects HEIC/HEIF sequences and uppercase mime types", () => {
    expect(isHeicFile(new File(["x"], "photo", { type: "image/heic-sequence" }))).toBe(true)
    expect(isHeicFile(new File(["x"], "photo", { type: "IMAGE/HEIF" }))).toBe(true)
  })

  it("detects by extension when mime is missing or wrong", () => {
    expect(isHeicFile(new File(["x"], "photo.heic", { type: "" }))).toBe(true)
    expect(isHeicFile(new File(["x"], "IMG_0001.HEIC", { type: "application/octet-stream" }))).toBe(true)
    expect(isHeicFile(new File(["x"], "photo.heif", { type: "image/png" }))).toBe(true)
  })

  it("rejects other image types", () => {
    expect(isHeicFile(new File(["x"], "photo.png", { type: "image/png" }))).toBe(false)
    expect(isHeicFile(new File(["x"], "photo.jpeg", { type: "image/jpeg" }))).toBe(false)
    expect(isHeicFile(new File(["x"], "photo.svg", { type: "image/svg+xml" }))).toBe(false)
    expect(isHeicFile(new File(["x"], "photo.webp", { type: "image/webp" }))).toBe(false)
    expect(isHeicFile(new File(["x"], "photo.heicx", { type: "image/png" }))).toBe(false)
  })
})

describe("compressImage", () => {
  it("returns SVG files unchanged", async () => {
    const file = new File(["<svg/>"], "test.svg", { type: "image/svg+xml" })
    expect(await compressImage(file, {})).toBe(file)
  })

  it("returns GIF files unchanged", async () => {
    const file = new File(["GIF89a"], "test.gif", { type: "image/gif" })
    expect(await compressImage(file, {})).toBe(file)
  })

  it("returns compressed file for JPEG", async () => {
    const file = new File(["fake-jpeg-data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockResolvedValue(new File(["x"], "photo.jpeg", { type: "image/jpeg" }))
    const result = await compressImage(file, { maxWidth: 800, quality: 0.7 })
    expect(result).not.toBe(file)
  })

  it("calls browser-image-compression with options", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockResolvedValue(new File(["x"], "photo.jpeg", { type: "image/jpeg" }))
    await compressImage(file, { maxWidth: 500, quality: 0.5, format: "image/webp" })
    expect(mockCompress).toHaveBeenCalledWith(file, { useWebWorker: false, maxWidthOrHeight: 500, initialQuality: 0.5, fileType: "image/webp" })
  })

  it("returns original file when compressed is larger", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockResolvedValue(new File(["larger-data-here"], "photo.jpeg", { type: "image/jpeg" }))
    const result = await compressImage(file, { maxWidth: 800 })
    expect(result).toBe(file)
  })

  it("keeps the compressed output when keepWhenLarger is set", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    const larger = new File(["larger-data-here"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockResolvedValue(larger)
    const result = await compressImage(file, { maxWidth: 800, keepWhenLarger: true })
    expect(result).toBe(larger)
  })

  it("returns the original on failure by default", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockRejectedValue(new Error("decode failed"))
    const result = await compressImage(file, { maxWidth: 800 })
    expect(result).toBe(file)
  })

  it("throws on failure when strict is set", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockRejectedValue(new Error("decode failed"))
    await expect(compressImage(file, { maxWidth: 800, strict: true })).rejects.toThrow("decode failed")
  })
})

describe("isCropSupported", () => {
  it("supports raster types by mime", () => {
    expect(isCropSupported("image/jpeg", undefined)).toBe(true)
    expect(isCropSupported("image/png", undefined)).toBe(true)
    expect(isCropSupported("image/webp", undefined)).toBe(true)
  })

  it("is case-insensitive for mime types", () => {
    expect(isCropSupported("IMAGE/JPEG", undefined)).toBe(true)
  })

  it("rejects SVG and GIF by mime", () => {
    expect(isCropSupported("image/svg+xml", undefined)).toBe(false)
    expect(isCropSupported("image/gif", undefined)).toBe(false)
  })

  it("rejects unsupported mime regardless of url", () => {
    expect(isCropSupported("image/gif", "https://example.com/photo.png")).toBe(false)
  })

  it("returns false when neither type nor url is available", () => {
    expect(isCropSupported(undefined, undefined)).toBe(false)
    expect(isCropSupported("", undefined)).toBe(false)
  })

  it("allows extensionless service URLs (legacy uploaded images)", () => {
    expect(isCropSupported(undefined, "/api/uploads/abc123?type=draft-image")).toBe(true)
    expect(isCropSupported(undefined, "https://example.com/images/uuid")).toBe(true)
  })

  it("rejects unsupported extensions in urls", () => {
    expect(isCropSupported(undefined, "https://example.com/img.gif")).toBe(false)
    expect(isCropSupported(undefined, "https://example.com/img.svg?token=1")).toBe(false)
  })

  it("handles data urls by mime", () => {
    expect(isCropSupported(undefined, "data:image/jpeg;base64,/9j/4AAQ")).toBe(true)
    expect(isCropSupported(undefined, "data:image/gif;base64,R0lGOD")).toBe(false)
    expect(isCropSupported(undefined, "data:image/svg+xml;base64,PHN2Zz4=")).toBe(false)
    expect(isCropSupported(undefined, "data:;base64,AAAA")).toBe(true)
  })
})
