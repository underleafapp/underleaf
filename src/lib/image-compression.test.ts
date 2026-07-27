import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { getTargetWidth, qualityFromLevel, compressImage, applyImageCrop } from "./image-compression"
import type { CropRect } from "@/types/block"

const { mockImage, triggerImageLoad } = vi.hoisted(() => {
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
}))

function setupCanvasMock() {
  mockCanvasCtx.drawImage.mockClear()
  mockCanvasCtx.imageSmoothingEnabled = false
  mockCanvasCtx.imageSmoothingQuality = "low"

  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCanvasCtx as unknown as CanvasRenderingContext2D)
  HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => {
    callback(new Blob(["fake-image-data"], { type: "image/png" }))
  })
}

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
    setupCanvasMock()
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

  it("compresses JPEG and returns new File with jpg extension", async () => {
    const file = new File(["fake-jpeg-data"], "photo.jpeg", { type: "image/jpeg" })
    const promise = compressImage(file, { maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    const result = await promise
    expect(result).not.toBe(file)
    expect(result.type).toBe("image/jpeg")
    expect(result.name).toMatch(/\.jpg$/)
  })

  it("compresses WebP", async () => {
    const file = new File(["fake-webp-data"], "img.webp", { type: "image/webp" })
    const promise = compressImage(file, { maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/webp")
  })

  it("converts PNG without alpha to JPEG", async () => {
    mockCanvasCtx.getImageData = vi.fn(() => ({
      data: new Uint8ClampedArray(400).fill(255),
    }))
    const file = new File(["fake-png-data"], "diagram.png", { type: "image/png" })
    const promise = compressImage(file, { maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/jpeg")
  })

  it("keeps PNG with alpha as PNG", async () => {
    const data = new Uint8ClampedArray(400)
    data[3] = 128
    mockCanvasCtx.getImageData = vi.fn(() => ({ data }))
    const file = new File(["fake-alpha-png"], "transparent.png", { type: "image/png" })
    const promise = compressImage(file, { maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/png")
  })

  it("returns original file when canvas context is null", async () => {
    let ctxCalls = 0
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      ctxCalls++
      if (ctxCalls <= 1) return mockCanvasCtx as unknown as CanvasRenderingContext2D
      return null
    })
    const file = new File(["data"], "test.png", { type: "image/png" })
    const promise = compressImage(file, { maxWidth: 800 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })

  it("returns original file when toBlob produces null", async () => {
    HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => callback(null))
    const file = new File(["data"], "test.jpeg", { type: "image/jpeg" })
    const promise = compressImage(file, { maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })

  it("respects explicit format option", async () => {
    const file = new File(["data"], "test.jpeg", { type: "image/jpeg" })
    const promise = compressImage(file, { format: "image/webp", maxWidth: 800, quality: 0.7 })
    triggerImageLoad()
    const result = await promise
    expect(result.type).toBe("image/webp")
  })

  it("skips compression when quality >= 0.9 and dimensions are close to natural", async () => {
    const file = new File(["data"], "test.jpeg", { type: "image/jpeg" })
    const promise = compressImage(file, { maxWidth: 950, maxHeight: 750, quality: 0.95 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })

  it("compresses when quality >= 0.9 but dimensions are smaller", async () => {
    const file = new File(["data"], "test.jpeg", { type: "image/jpeg" })
    const promise = compressImage(file, { maxWidth: 500, quality: 0.95 })
    triggerImageLoad()
    expect(await promise).not.toBe(file)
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
    let ctxCalls = 0
    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      ctxCalls++
      if (ctxCalls <= 1) return mockCanvasCtx as unknown as CanvasRenderingContext2D
      return null
    })
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const promise = applyImageCrop(file, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
    triggerImageLoad()
    expect(await promise).toBe(file)
  })
})
