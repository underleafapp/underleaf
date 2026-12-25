import { describe, it, expect, vi, beforeAll } from "vitest"
import {
  getTargetWidth,
  qualityFromLevel,
  compressImage,
  isHeicFile,
} from "./image-compression"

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
  const imageMock = vi.fn(function () {
    mockImage.onload = null
    mockImage.onerror = null
    mockImage.src = ""
    return mockImage
  })
  vi.stubGlobal("Image", imageMock)
  if (typeof window !== "undefined") {
    window.Image = imageMock as any
    (window as any).createImageBitmap = undefined
  }
  (globalThis as any).createImageBitmap = undefined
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
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCanvasCtx as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback) => {
    callback(new Blob(["fake-image-data"], { type: "image/png" }))
  })
}

describe("Image Processing & Upload Pipeline Adversarial Tests", () => {
  describe("getTargetWidth extreme math bounds", () => {
    it("never returns values smaller than 100 or larger than naturalWidth", () => {
      expect(getTargetWidth(100, 1920, 160, 200)).toBe(1260)
      expect(getTargetWidth(0, 1920, 160, 200)).toBe(100) // Lower bounded at 100
      expect(getTargetWidth(-50, 1920, 160, 200)).toBe(100)
      expect(getTargetWidth(500, 1920, 160, 200)).toBe(1920) // Upper bounded at naturalWidth
    })

    it("handles 0 or negative content area width without returning negative target", () => {
      expect(getTargetWidth(100, 1920, 0, 200)).toBe(100)
      expect(getTargetWidth(100, 1920, -50, 200)).toBe(100)
    })
  })

  describe("qualityFromLevel adversarial inputs", () => {
    it("always clamps quality in [0.1, 0.95] even with extreme levels or file sizes", () => {
      expect(qualityFromLevel(-100, 1024)).toBe(0.1)
      expect(qualityFromLevel(0, 1024)).toBe(0.1)
      expect(qualityFromLevel(100, 1024)).toBeLessThanOrEqual(0.95)
      expect(qualityFromLevel(500, 1024)).toBeLessThanOrEqual(0.95)
      expect(qualityFromLevel(80, 50 * 1024 * 1024)).toBeGreaterThanOrEqual(0.1)
      expect(qualityFromLevel(80, 50 * 1024 * 1024)).toBeLessThanOrEqual(0.95)
    })
  })

  describe("HEIC / HEIF handling and decoding assertions", () => {
    it("identifies HEIC files from MIME and file name extension", () => {
      expect(isHeicFile(new File([], "photo.heic", { type: "" }))).toBe(true)
      expect(isHeicFile(new File([], "photo.HEIF", { type: "" }))).toBe(true)
      expect(isHeicFile(new File([], "photo.jpg", { type: "image/heic" }))).toBe(true)
      expect(isHeicFile(new File([], "photo.jpg", { type: "image/heif" }))).toBe(true)
      expect(isHeicFile(new File([], "photo.png", { type: "image/png" }))).toBe(false)
    })
  })

  describe("SVG malicious payloads & compression pass-through", () => {
    it("compressImage returns SVG and GIF untouched without invoking compressor", async () => {
      const svgFile = new File(["<svg><script>evil()</script></svg>"], "evil.svg", { type: "image/svg+xml" })
      const compressed = await compressImage(svgFile, { maxWidth: 500, quality: 0.8 })
      expect(compressed).toBe(svgFile)
      expect(mockCompress).not.toHaveBeenCalled()
    })

    it("compressImage falls back to original file when compression fails under non-strict mode", async () => {
      mockCompress.mockRejectedValueOnce(new Error("Decoder crash"))
      const jpgFile = new File(["broken"], "broken.jpg", { type: "image/jpeg" })
      const result = await compressImage(jpgFile, { strict: false })
      expect(result).toBe(jpgFile)
    })

    it("compressImage throws when compression fails under strict mode", async () => {
      mockCompress.mockRejectedValueOnce(new Error("Decoder crash"))
      const jpgFile = new File(["broken"], "broken.jpg", { type: "image/jpeg" })
      await expect(compressImage(jpgFile, { strict: true })).rejects.toThrow("Decoder crash")
    })
  })
})
