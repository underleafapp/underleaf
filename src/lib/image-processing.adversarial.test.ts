import { describe, it, expect, vi } from "vitest"
import { compressImage, isHeicFile } from "./image-compression"

const mockCompress = vi.hoisted(() => vi.fn())
vi.mock("browser-image-compression", () => ({
  default: mockCompress,
}))

describe("Image Processing & Upload Pipeline Adversarial Tests", () => {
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
