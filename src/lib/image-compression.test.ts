import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { getTargetWidth, qualityFromLevel, compressImage, applyImageCrop, isCropSupported, ensureDecodableImage, isHeicFile, HEIC_UNSUPPORTED_MESSAGE } from "./image-compression"

const mockCompress = vi.hoisted(() => vi.fn())
vi.mock("browser-image-compression", () => ({
  default: mockCompress,
}))

const { mockImage, triggerImageLoad, triggerImageError } = vi.hoisted(() => {
  let onloadHandler: (() => void) | null = null
  let onerrorHandler: (() => void) | null = null

  const img = {
    naturalWidth: 1000,
    naturalHeight: 800,
    get onload() { return onloadHandler },
    set onload(h: (() => void) | null) { onloadHandler = h },
    get onerror() { return onerrorHandler },
    set onerror(h: (() => void) | null) { onerrorHandler = h },
    src: "",
  }

  return {
    mockImage: img,
    triggerImageLoad() { onloadHandler?.() },
    triggerImageError() { onerrorHandler?.() },
  }
})

beforeAll(() => {
  vi.stubGlobal("Image", vi.fn(() => {
    mockImage.onload = null
    mockImage.onerror = null
    mockImage.src = ""
    return mockImage
  }))
  URL.createObjectURL = vi.fn(() => "blob:mock-url")
  URL.revokeObjectURL = vi.fn()
})

const mockCanvasCtx = vi.hoisted(() => ({
  drawImage: vi.fn(),
  imageSmoothingEnabled: false,
  imageSmoothingQuality: "low",
  getImageData: vi.fn(() => ({
    data: new Uint8ClampedArray(400),
  })),
  transferFromImageBitmap: vi.fn(),
}))

function setupCanvasMock() {
  mockCanvasCtx.drawImage.mockClear()
  mockCanvasCtx.imageSmoothingEnabled = false
  mockCanvasCtx.imageSmoothingQuality = "low"

  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCanvasCtx as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => {
    callback(new Blob(["fake-image-data"], { type: "image/png" }))
  })
}

beforeEach(() => {
  mockImage.naturalWidth = 1000
  mockImage.naturalHeight = 800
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

describe("ensureDecodableImage", () => {
  beforeEach(() => {
    setupCanvasMock()
  })

  it("returns non-HEIC files unchanged", async () => {
    const png = new File(["png"], "photo.png", { type: "image/png" })
    expect(await ensureDecodableImage(png)).toBe(png)
    const jpeg = new File(["jpg"], "photo.jpg", { type: "image/jpeg" })
    expect(await ensureDecodableImage(jpeg)).toBe(jpeg)
    const svg = new File(["<svg/>"], "icon.svg", { type: "image/svg+xml" })
    expect(await ensureDecodableImage(svg)).toBe(svg)
  })

  it("converts HEIC to JPEG preserving the base name", async () => {
    const file = new File(["heic"], "IMG_0001.HEIC", { type: "image/heic" })
    const promise = ensureDecodableImage(file)
    triggerImageLoad()
    const result = await promise
    expect(result).not.toBe(file)
    expect(result.type).toBe("image/jpeg")
    expect(result.name).toBe("IMG_0001.jpg")
  })

  it("converts HEIF by mime even without a file extension", async () => {
    const file = new File(["heif"], "clipboard", { type: "image/heif" })
    const promise = ensureDecodableImage(file)
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/jpeg")
    expect(result.name).toBe("clipboard.jpg")
  })

  it("uses a generic name when the original has no name", async () => {
    const file = new File(["heic"], "", { type: "image/heic" })
    const promise = ensureDecodableImage(file)
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/jpeg")
    expect(result.name).toBe("image.jpg")
  })

  it("downscales large HEIC images to MAX_HEIC_DIM", async () => {
    mockImage.naturalWidth = 5712
    mockImage.naturalHeight = 4284
    const file = new File(["heic"], "big.heic", { type: "image/heic" })
    const promise = ensureDecodableImage(file)
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/jpeg")
    const drawArgs = mockCanvasCtx.drawImage.mock.calls[0]
    expect(drawArgs[3]).toBe(3200)
    expect(drawArgs[4]).toBe(2400)
  })

  it("throws a clear error when the image fails to load", async () => {
    const file = new File(["heic"], "broken.heic", { type: "image/heic" })
    const promise = ensureDecodableImage(file)
    triggerImageError()
    await expect(promise).rejects.toThrow(HEIC_UNSUPPORTED_MESSAGE)
  })

  it("throws a clear error when canvas cannot produce a blob", async () => {
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => {
      callback(null)
    })
    const file = new File(["heic"], "photo.heic", { type: "image/heic" })
    const promise = ensureDecodableImage(file)
    triggerImageLoad()
    await expect(promise).rejects.toThrow(HEIC_UNSUPPORTED_MESSAGE)
  })
})

describe("getTargetWidth", () => {
  it("calculates width based on percentage of content area", () => {
    expect(getTargetWidth(50, 1000, 210, 200)).toBe(827)
  })
  it("clamps to natural width", () => {
    expect(getTargetWidth(100, 100, 210, 200)).toBe(100)
  })
  it("has minimum of 100px", () => {
    expect(getTargetWidth(1, 1000, 210, 200)).toBe(100)
  })
  it("uses default DPI of 200", () => {
    expect(getTargetWidth(100, 5000, 210)).toBe(1654)
  })
  it("works with different DPI", () => {
    expect(getTargetWidth(100, 5000, 210, 300)).toBe(2480)
  })
  it("works with different content area widths", () => {
    expect(getTargetWidth(100, 5000, 160, 200)).toBe(1260)
  })
  it("handles 0% display width", () => {
    expect(getTargetWidth(0, 1000, 210, 200)).toBe(100)
  })
})

describe("qualityFromLevel", () => {
  it("returns 0.95 for max level with tiny file", () => {
    expect(qualityFromLevel(100, 100)).toBe(0.95)
  })
  it("returns 0.1 for min level at any size", () => {
    expect(qualityFromLevel(0, 100)).toBe(0.1)
  })
  it("adjusts quality based on file size", () => {
    expect(qualityFromLevel(50, 10 * 1024 * 1024)).toBeLessThan(qualityFromLevel(50, 500 * 1024))
  })
  it("caps quality at 0.95", () => {
    expect(qualityFromLevel(100, 1)).toBe(0.95)
  })
  it("floors quality at 0.1", () => {
    expect(qualityFromLevel(0, Number.MAX_SAFE_INTEGER)).toBe(0.1)
  })
  it("handles zero file size", () => {
    expect(qualityFromLevel(50, 0)).toBeGreaterThanOrEqual(0.1)
  })
  it("produces decreasing quality with file size", () => {
    const levels = [0, 500, 1000, 2000].map(mb => qualityFromLevel(50, mb * 1024 * 1024))
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeLessThanOrEqual(levels[i - 1])
    }
  })
})

describe("compressImage", () => {
  beforeEach(() => {
    mockImage.naturalWidth = 1000
    mockImage.naturalHeight = 800
  })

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
    expect(mockCompress).toHaveBeenCalledWith(file, { maxWidthOrHeight: 500, initialQuality: 0.5, fileType: "image/webp" })
  })

  it("returns original file when compressed is larger", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    mockCompress.mockResolvedValue(new File(["larger-data-here"], "photo.jpeg", { type: "image/jpeg" }))
    const result = await compressImage(file, { maxWidth: 800 })
    expect(result).toBe(file)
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

  it("rejects SVG, GIF, HEIC, and HEIF by mime", () => {
    expect(isCropSupported("image/svg+xml", undefined)).toBe(false)
    expect(isCropSupported("image/gif", undefined)).toBe(false)
    expect(isCropSupported("image/heic", undefined)).toBe(false)
    expect(isCropSupported("image/heif", undefined)).toBe(false)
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
    expect(isCropSupported(undefined, "https://example.com/img.heic#frag")).toBe(false)
    expect(isCropSupported(undefined, "https://example.com/img.heif")).toBe(false)
  })

  it("handles data urls by mime", () => {
    expect(isCropSupported(undefined, "data:image/jpeg;base64,/9j/4AAQ")).toBe(true)
    expect(isCropSupported(undefined, "data:image/gif;base64,R0lGOD")).toBe(false)
    expect(isCropSupported(undefined, "data:image/svg+xml;base64,PHN2Zz4=")).toBe(false)
    expect(isCropSupported(undefined, "data:;base64,AAAA")).toBe(true)
  })
})

describe("applyImageCrop", () => {
  beforeEach(() => {
    setupCanvasMock()
    mockImage.naturalWidth = 1000
    mockImage.naturalHeight = 800
  })

  it("returns SVG files unchanged", async () => {
    const file = new File(["<svg/>"], "test.svg", { type: "image/svg+xml" })
    expect(await applyImageCrop(file, { x: 0, y: 0, width: 1, height: 1 })).toBe(file)
  })

  it("returns GIF files unchanged", async () => {
    const file = new File(["GIF89a"], "test.gif", { type: "image/gif" })
    expect(await applyImageCrop(file, { x: 0, y: 0, width: 1, height: 1 })).toBe(file)
  })

  it("returns HEIC files unchanged", async () => {
    const file = new File(["heic-data"], "img.heic", { type: "image/heic" })
    expect(await applyImageCrop(file, { x: 0, y: 0, width: 1, height: 1 })).toBe(file)
  })

  it("crops JPEG image", async () => {
    const file = new File(["data"], "photo.jpeg", { type: "image/jpeg" })
    const promise = applyImageCrop(file, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
    triggerImageLoad()
    const result = await promise
    expect(result).not.toBe(file)
    expect(result.type).toBe("image/jpeg")
  })

  it("returns original when crop has zero or negative width", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const promise = applyImageCrop(file, { x: 0, y: 0, width: 0, height: 0 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })

  it("returns original when canvas context is null", async () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null)
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const promise = applyImageCrop(file, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })
})
