import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { createImagePreview } from "./image-preview"

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  naturalWidth = 0
  naturalHeight = 0
  set src(_v: string) {
    queueMicrotask(() => this.onerror?.())
  }
}

class FakeLoadedImage extends FakeImage {
  naturalWidth = 1200
  naturalHeight = 900
  set src(_v: string) {
    queueMicrotask(() => this.onload?.())
  }
}

describe("createImagePreview", () => {
  beforeEach(() => {
    vi.stubGlobal("Image", FakeImage)
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:mock") })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("falls back to a raw object URL when createImageBitmap is unavailable", async () => {
    vi.stubGlobal("createImageBitmap", undefined)
    const file = new File(["x"], "pic.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(0)
    expect(result.naturalHeight).toBe(0)
  })

  it("measures dimensions in the fallback when the image loads", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.reject(new Error("NotSupportedError"))))
    vi.stubGlobal("Image", FakeLoadedImage)
    const file = new File(["<svg/>"], "pic.svg", { type: "image/svg+xml" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(1200)
    expect(result.naturalHeight).toBe(900)
  })

  it("keeps the original file URL for images at or below the preview size", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 100, height: 80, close })))
    const file = new File(["x"], "small.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(100)
    expect(result.naturalHeight).toBe(80)
    expect(close).toHaveBeenCalled()
  })

  it("closes the bitmap when downscaling fails", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })))
    const file = new File(["x"], "large.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(close).toHaveBeenCalled()
  })
})
