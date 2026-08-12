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

  it("returns an empty preview when object URL creation fails in the fallback", async () => {
    vi.stubGlobal("createImageBitmap", undefined)
    vi.mocked(URL.createObjectURL).mockReturnValue("")
    const file = new File(["x"], "pic.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("")
    expect(result.naturalWidth).toBe(0)
    expect(result.naturalHeight).toBe(0)
  })

  it("returns an empty preview when object URL creation fails for an in-memory image", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 100, height: 80, close: vi.fn() })))
    vi.mocked(URL.createObjectURL).mockReturnValue("")
    const file = new File(["x"], "small.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("")
    expect(result.naturalWidth).toBe(100)
    expect(result.naturalHeight).toBe(80)
  })

  it("downscales via canvas and returns the compressed preview", async () => {
    const close = vi.fn()
    const drawImage = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })))
    const canvasProto = HTMLCanvasElement.prototype
    const getContextSpy = vi.spyOn(canvasProto, "getContext").mockReturnValue({
      drawImage,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
    } as unknown as CanvasRenderingContext2D)
    const toBlobSpy = vi.spyOn(canvasProto, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      cb: BlobCallback,
    ) {
      cb(new Blob(["preview"], { type: "image/jpeg" }))
    })

    const file = new File(["x"], "large.png", { type: "image/png" })
    const result = await createImagePreview(file)

    expect(drawImage).toHaveBeenCalled()
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(4000)
    expect(result.naturalHeight).toBe(3000)
    expect(close).toHaveBeenCalled()
    getContextSpy.mockRestore()
    toBlobSpy.mockRestore()
  })

  it("falls back to the object URL when the canvas produces no blob", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })))
    const canvasProto = HTMLCanvasElement.prototype
    const getContextSpy = vi.spyOn(canvasProto, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    const toBlobSpy = vi.spyOn(canvasProto, "toBlob").mockImplementation(function (
      this: HTMLCanvasElement,
      cb: BlobCallback,
    ) {
      cb(null)
    })

    const file = new File(["x"], "large.png", { type: "image/png" })
    const result = await createImagePreview(file)

    expect(result.preview).toBe("blob:mock")
    expect(close).toHaveBeenCalled()
    getContextSpy.mockRestore()
    toBlobSpy.mockRestore()
  })

  it("falls back to the object URL when no 2D context is available", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })))
    const canvasProto = HTMLCanvasElement.prototype
    const getContextSpy = vi.spyOn(canvasProto, "getContext").mockReturnValue(null)

    const file = new File(["x"], "large.png", { type: "image/png" })
    const result = await createImagePreview(file)

    expect(result.preview).toBe("blob:mock")
    expect(close).toHaveBeenCalled()
    getContextSpy.mockRestore()
  })

  it("falls back to the object URL when the bitmap never loads in the fallback", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.reject(new Error("NotSupportedError"))))
    const file = new File(["<svg/>"], "pic.svg", { type: "image/svg+xml" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(0)
    expect(result.naturalHeight).toBe(0)
  })

  it("returns an empty preview when URL.createObjectURL is missing", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 100, height: 80, close: vi.fn() })))
    vi.stubGlobal("URL", {})
    const file = new File(["x"], "small.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("")
    expect(result.naturalWidth).toBe(100)
    expect(result.naturalHeight).toBe(80)
  })

  it("tolerates a bitmap close() that throws", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() =>
      Promise.resolve({ width: 100, height: 80, close: () => { throw new Error("close failed") } }),
    ))
    const file = new File(["x"], "small.png", { type: "image/png" })
    const result = await createImagePreview(file)
    expect(result.preview).toBe("blob:mock")
    expect(result.naturalWidth).toBe(100)
    expect(result.naturalHeight).toBe(80)
  })

  it("falls back and closes the bitmap when the canvas pipeline throws", async () => {
    const close = vi.fn()
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close })))
    const canvasProto = HTMLCanvasElement.prototype
    const getContextSpy = vi.spyOn(canvasProto, "getContext").mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    const toBlobSpy = vi.spyOn(canvasProto, "toBlob").mockImplementation(() => {
      throw new Error("toBlob exploded")
    })

    const file = new File(["x"], "large.png", { type: "image/png" })
    const result = await createImagePreview(file)

    expect(result.preview).toBe("blob:mock")
    expect(close).toHaveBeenCalled()
    getContextSpy.mockRestore()
    toBlobSpy.mockRestore()
  })
})
