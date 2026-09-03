import { describe, it, expect, vi, beforeAll } from "vitest"
import {
  getTargetWidth,
  qualityFromLevel,
  compressImage,
  applyImageCrop,
  isCropSupported,
  isHeicFile,
  assertImageDecodable,
  HEIC_UNSUPPORTED_MESSAGE,
} from "./image-compression"
import { validateImageFile, isImageFile } from "./validation"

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
  const imageMock = vi.fn(() => {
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
  describe("validateImageFile & isImageFile boundary & security tests", () => {
    it("rejects files exceeding 20MB limit", () => {
      const hugeFile = new File([new ArrayBuffer(21 * 1024 * 1024)], "huge.png", { type: "image/png" })
      expect(validateImageFile(hugeFile)).toBe("Image must be smaller than 20MB")
    })

    it("rejects non-image files masquerading as images", () => {
      const htmlFile = new File(["<script>alert(1)</script>"], "payload.html", { type: "text/html" })
      expect(validateImageFile(htmlFile)).toContain("Unsupported image type")

      const exeFile = new File(["MZ..."], "virus.exe", { type: "application/x-msdownload" })
      expect(validateImageFile(exeFile)).toContain("Unsupported image type")
    })

    it("accepts all supported image formats across extensions and MIME types", () => {
      const validCases = [
        new File(["dummy"], "photo.jpg", { type: "image/jpeg" }),
        new File(["dummy"], "photo.jpeg", { type: "image/jpeg" }),
        new File(["dummy"], "photo.png", { type: "image/png" }),
        new File(["dummy"], "anim.gif", { type: "image/gif" }),
        new File(["dummy"], "modern.webp", { type: "image/webp" }),
        new File(["dummy"], "vector.svg", { type: "image/svg+xml" }),
        new File(["dummy"], "iphone.heic", { type: "image/heic" }),
        new File(["dummy"], "iphone.heif", { type: "image/heif" }),
      ]

      for (const file of validCases) {
        expect(isImageFile(file)).toBe(true)
        expect(validateImageFile(file)).toBeNull()
      }
    })
  })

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

  describe("applyImageCrop adversarial crop parameters", () => {
    beforeAll(() => {
      setupCanvasMock()
    })

    it("clamps out-of-bounds crop rectangles cleanly", async () => {
      const file = new File(["dummy"], "image.png", { type: "image/png" })
      const cropPromise = applyImageCrop(file, {
        x: -0.5,
        y: -0.2,
        width: 1.5,
        height: 1.8,
      })

      triggerImageLoad()
      const cropped = await cropPromise
      expect(cropped).toBeInstanceOf(File)
      expect(mockCanvasCtx.drawImage).toHaveBeenCalled()
      // Verify drawImage was called with clamped source coordinates
      const [, sx, sy, sw, sh] = mockCanvasCtx.drawImage.mock.calls[0]
      expect(sx).toBeGreaterThanOrEqual(0)
      expect(sy).toBeGreaterThanOrEqual(0)
      expect(sw).toBeLessThanOrEqual(1000)
      expect(sh).toBeLessThanOrEqual(800)
    })

    it("passes uncropped SVG and GIF files through untouched without rasterizing", async () => {
      const svgFile = new File(["<svg></svg>"], "test.svg", { type: "image/svg+xml" })
      const gifFile = new File(["GIF89a..."], "test.gif", { type: "image/gif" })

      expect(isCropSupported(svgFile, undefined)).toBe(false)
      expect(isCropSupported(gifFile, undefined)).toBe(false)
      expect(await applyImageCrop(svgFile, { x: 0, y: 0, width: 0.5, height: 0.5 })).toBe(svgFile)
      expect(await applyImageCrop(gifFile, { x: 0, y: 0, width: 0.5, height: 0.5 })).toBe(gifFile)
    })

    it("returns original file and revokes object URL when image loading fails", async () => {
      const file = new File(["corrupted"], "corrupt.png", { type: "image/png" })
      const cropPromise = applyImageCrop(file, { x: 0, y: 0, width: 0.5, height: 0.5 })

      triggerImageError()
      const result = await cropPromise
      expect(result).toBe(file)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url")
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

    it("assertImageDecodable passes non-HEIC files through without error", async () => {
      const pngFile = new File([], "photo.png", { type: "image/png" })
      await expect(assertImageDecodable(pngFile)).resolves.toBeUndefined()
    })

    it("assertImageDecodable throws unsupported message when decode fails", async () => {
      const heicFile = new File([], "photo.heic", { type: "image/heic" })
      const decodePromise = assertImageDecodable(heicFile)

      triggerImageError()
      await expect(decodePromise).rejects.toThrow(HEIC_UNSUPPORTED_MESSAGE)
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
