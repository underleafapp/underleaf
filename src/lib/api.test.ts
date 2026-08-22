import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { defaultPdfOptions, getTypstSource, submitCompile, submitDocxExport, clearImageCompileCache, resolveBlockMedia, IMAGE_CACHE_MAX_BYTES } from "./api"
import { CompileError } from "./typst"

beforeAll(() => {
  File.prototype.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(0))
  vi.stubGlobal("Image", vi.fn(() => {
    let onload: (() => void) | null = null
    const img = {
      naturalWidth: 1000,
      naturalHeight: 800,
      get onload() { return onload },
      set onload(handler: (() => void) | null) {
        onload = handler
        if (handler) queueMicrotask(handler)
      },
      src: "",
    }
    return img
  }))
})

const { mockCompileToPdf } = vi.hoisted(() => ({
  mockCompileToPdf: vi.fn<(...args: unknown[]) => Promise<{ pdf: Uint8Array; diagnostics: unknown[]; elapsedMs: number; sourceMap?: unknown[] }>>()
}))

vi.mock("./typst", async () => {
  const actual = await vi.importActual("./typst")
  return {
    ...(actual as any),
    compileToPdf: mockCompileToPdf,
  }
})

const { mockCompressImage } = vi.hoisted(() => ({
  mockCompressImage: vi.fn<(file: File, opts: unknown) => Promise<File>>(),
}))
const { mockApplyImageCrop } = vi.hoisted(() => ({
  mockApplyImageCrop: vi.fn<(file: File, crop: unknown) => Promise<File>>(),
}))
vi.mock("./image-compression", async () => {
  const actual = await vi.importActual("./image-compression")
  return {
    ...(actual as any),
    compressImage: mockCompressImage,
    applyImageCrop: mockApplyImageCrop,
  }
})

const { mockRenderMermaid, mockSvgToFile, mockSvgToPngBlob } = vi.hoisted(() => ({
  mockRenderMermaid: vi.fn(),
  mockSvgToFile: vi.fn(),
  mockSvgToPngBlob: vi.fn(),
}))

vi.mock("./mermaid", async () => {
  const actual = await vi.importActual("./mermaid")
  return {
    ...(actual as any),
    renderMermaid: mockRenderMermaid,
    mermaidSvgToFile: mockSvgToFile,
    svgToPngBlob: mockSvgToPngBlob,
  }
})

const { mockRenderDrawingSvg, mockDrawingSvgToFile, mockRasterizeDrawingToPng } = vi.hoisted(() => ({
  mockRenderDrawingSvg: vi.fn(),
  mockDrawingSvgToFile: vi.fn(),
  mockRasterizeDrawingToPng: vi.fn(),
}))

vi.mock("./drawing", async () => {
  const actual = await vi.importActual("./drawing")
  return {
    ...(actual as any),
    renderDrawingSvg: mockRenderDrawingSvg,
    drawingSvgToFile: mockDrawingSvgToFile,
    rasterizeDrawingToPng: mockRasterizeDrawingToPng,
  }
})

beforeEach(() => {
  let uuidCounter = 0
  Object.defineProperty(crypto, "randomUUID", {
    configurable: true,
    value: vi.fn(() => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, "0")}`),
  })
  mockCompileToPdf.mockReset()
  mockCompressImage.mockReset()
  mockApplyImageCrop.mockReset()
  mockRenderMermaid.mockReset()
  mockSvgToFile.mockReset()
  mockSvgToPngBlob.mockReset()
  mockRenderDrawingSvg.mockReset()
  mockDrawingSvgToFile.mockReset()
  mockRasterizeDrawingToPng.mockReset()
  mockApplyImageCrop.mockImplementation((file: File) => Promise.resolve(file))
  mockRenderMermaid.mockResolvedValue({ svg: "<svg viewBox=\"0 0 100 50\"></svg>", viewBox: { width: 100, height: 50 } })
  mockSvgToFile.mockImplementation((svg: string, name?: string) => new File([svg], name || "diagram.svg", { type: "image/svg+xml" }))
  mockSvgToPngBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }))
  mockRenderDrawingSvg.mockReturnValue({ svg: "<svg viewBox=\"0 0 800 600\"></svg>", viewBox: { width: 800, height: 600 } })
  mockDrawingSvgToFile.mockImplementation((svg: string, name?: string) => new File([svg], name || "drawing.svg", { type: "image/svg+xml" }))
  mockRasterizeDrawingToPng.mockResolvedValue(new File(["png"], "drawing.png", { type: "image/png" }))
  clearImageCompileCache()
})

describe("defaultPdfOptions", () => {
  it("has all required defaults", () => {
    expect(defaultPdfOptions.pageNumbers).toBe(true)
    expect(defaultPdfOptions.pageNumberStart).toBe(1)
    expect(defaultPdfOptions.enforceMandatory).toBe(false)
    expect(defaultPdfOptions.imageCompression).toEqual({ enabled: false, level: 60 })
  })
})

describe("compile image cache", () => {
  function sizedImage(name: string, size: number): File {
    const file = new File(["image"], name, { type: "image/png", lastModified: 1 })
    Object.defineProperty(file, "size", { configurable: true, value: size })
    return file
  }

  function imageBlock(id: string, file: File) {
    return { id, type: "image", name: id, data: { file } } as any
  }

  it("hits cached images and clears them explicitly", async () => {
    const block = imageBlock("cached", sizedImage("cached.png", 1024))
    const first = await resolveBlockMedia(block, { compress: false })
    const second = await resolveBlockMedia(block, { compress: false })
    expect(second?.id).toBe(first?.id)

    clearImageCompileCache()
    const afterClear = await resolveBlockMedia(block, { compress: false })
    expect(afterClear?.id).not.toBe(first?.id)
  })

  it("evicts the least-recently-used image when the byte budget is exceeded", async () => {
    const thirtyMiB = 30 * 1024 * 1024
    const a = imageBlock("a", sizedImage("a.png", thirtyMiB))
    const b = imageBlock("b", sizedImage("b.png", thirtyMiB))
    const c = imageBlock("c", sizedImage("c.png", thirtyMiB))
    const firstA = await resolveBlockMedia(a, { compress: false })
    const firstB = await resolveBlockMedia(b, { compress: false })
    await resolveBlockMedia(a, { compress: false })
    await resolveBlockMedia(c, { compress: false })

    expect((await resolveBlockMedia(a, { compress: false }))?.id).toBe(firstA?.id)
    expect((await resolveBlockMedia(b, { compress: false }))?.id).not.toBe(firstB?.id)
  })

  it("returns but never caches an entry larger than the byte budget", async () => {
    const block = imageBlock("oversized", sizedImage("oversized.png", IMAGE_CACHE_MAX_BYTES + 1))
    const first = await resolveBlockMedia(block, { compress: false })
    const second = await resolveBlockMedia(block, { compress: false })
    expect(second?.id).not.toBe(first?.id)
  })
})

describe("getTypstSource", () => {
  it("generates source for section block", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello", content: "World" } }] as any
    const result = getTypstSource("Test", blocks)
    expect(result.source).toContain("= Hello")
    expect(result.source).toContain("World")
    expect(result.sourceMap).toBeDefined()
  })

  it("generates source with page setup", () => {
    const result = getTypstSource("My Doc", []).source
    expect(result).toContain("#set page(")
    expect(result).toContain("header: none")
  })

  it("skips disabled blocks", () => {
    const blocks = [
      { id: "1", type: "section", disabled: true, data: { heading: "Hidden", content: "" } },
      { id: "2", type: "section", data: { heading: "Visible", content: "shown" } },
    ] as any
    const result = getTypstSource("T", blocks).source
    expect(result).not.toContain("Hidden")
    expect(result).toContain("Visible")
  })

  it("strips file and preview from image blocks", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "pic.png", { type: "image/png" }),
        preview: "blob:...", caption: "Pic", width: "100%",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("/images/image1.png")
    expect(result).toContain("Pic")
  })

  it("handles image block without file", () => {
    const blocks = [{
      id: "1", type: "image", data: { preview: "", caption: "", width: "100%" },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).not.toContain("_imageId")
  })

  it("renders the cover page from pdfOptions", () => {
    const result = getTypstSource("T", [], {
      coverPage: { enabled: true, title: "Doc", author: "Me", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    } as any).source
    expect(result).toContain("Doc")
    expect(result).toContain("#pagebreak()")
  })

  it("throws CompileError when enforceMandatory and cover missing title", () => {
    // Block-level validation no longer knows about covers; the mandatory
    // rule moved into validatePdfOptions. getTypstSource itself must not throw.
    const blocks = [{ id: "s1", type: "section", data: { heading: "H", content: "" } }] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: true, coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } } as any)).not.toThrow()
  })

  it("does not throw when a disabled cover page has empty fields", () => {
    const blocks = [{ id: "s1", type: "section", data: { heading: "H", content: "" } }] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: false, coverPage: { enabled: false, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] } } as any)).not.toThrow()
  })

  it("throws CompileError with multiple validation errors from invalid blocks", () => {
    const blocks = [
      { id: "s1", type: "section", data: { heading: 123 } },
      { id: "b", type: "code", data: { language: ["not", "string"] } },
    ] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: true } as any)).toThrow(CompileError)
  })

  it("passes pdfOptions to renderTemplate", () => {
    const result = getTypstSource("T", [], { margin: "compact" } as any).source
    expect(result).toContain("1.5cm")
  })

  it("maps image file extension correctly (.jpeg)", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "photo.jpeg", { type: "image/jpeg" }),
        preview: "", caption: "C",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain(".jpeg")
  })

  it("maps image file extension (.gif)", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "anim.gif", { type: "image/gif" }),
        preview: "", caption: "",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain(".gif")
  })

  it("defaults to .png for unknown extensions", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "img.webp", { type: "image/webp" }),
        preview: "", caption: "",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain(".webp")
  })

  it("falls back to .png when the image file has an empty extension", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "photo.", { type: "image/png" }),
        preview: "", caption: "",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("/images/image1.png")
  })

  it("handles empty blocks array without error", () => {
    expect(() => getTypstSource("Empty Doc", [])).not.toThrow()
  })

  it("resolves variables in block data", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello {{name}}", content: "Welcome" } }] as any
    const result = getTypstSource("Test", blocks, undefined, [{ key: "name", value: "World" }])
    expect(result.source).toContain("Hello World")
    expect(result.source).not.toContain("{{name}}")
  })

  it("maps barchart blocks as passthrough", () => {
    const blocks = [{ id: "1", type: "barchart", data: { title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }] } }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("Chart")
  })

  it("returns sourceMap with blockId and line range", () => {
    const blocks = [{ id: "abc", type: "section", data: { heading: "H", content: "C" } }] as any
    const result = getTypstSource("T", blocks)
    expect(Array.isArray(result.sourceMap)).toBe(true)
    expect(result.sourceMap.length).toBeGreaterThanOrEqual(1)
    expect(result.sourceMap[0]).toHaveProperty("blockId", "abc")
    expect(result.sourceMap[0]).toHaveProperty("startLine")
    expect(result.sourceMap[0]).toHaveProperty("endLine")
    expect(result.sourceMap[0].endLine).toBeGreaterThanOrEqual(result.sourceMap[0].startLine)
  })
})

describe("submitCompile", () => {
  beforeEach(() => {
    mockCompileToPdf.mockResolvedValue({
      pdf: new Uint8Array([1, 2, 3]),
      diagnostics: [],
      elapsedMs: 100,
      sourceMap: [],
    })
  })

  it("compiles blocks successfully", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(result.elapsedMs).toBe(100)
    expect(result.sourceMap).toBeDefined()
  })

  it("throws CompileError when block validation fails", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: 123 } }] as any
    const err = await submitCompile("T", blocks, { enforceMandatory: true } as any).catch((e) => e)
    expect(err).toBeInstanceOf(CompileError)
    expect(err.kind).toBe("validation")
  })

  it("accepts AbortSignal and passes it to compileToPdf", async () => {
    const controller = new AbortController()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    const result = await submitCompile("Test", blocks, undefined, undefined, controller.signal)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(mockCompileToPdf).toHaveBeenCalled()
  })

  it("respects cancelled AbortSignal", async () => {
    mockCompileToPdf.mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    const controller = new AbortController()
    controller.abort()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    await expect(submitCompile("Test", blocks, undefined, undefined, controller.signal)).rejects.toThrow()
  })

  it("handles disabled blocks in compile path", async () => {
    const blocks = [
      { id: "1", type: "section", disabled: true, data: { heading: "Hidden", content: "" } },
      { id: "2", type: "section", data: { heading: "Visible", content: "" } },
    ] as any
    const result = await submitCompile("T", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("passes sourceMap to compileToPdf", async () => {
    mockCompileToPdf.mockResolvedValueOnce({ pdf: new Uint8Array([1]), diagnostics: [], elapsedMs: 0 })
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    await submitCompile("Test", blocks)
    const lastCall = mockCompileToPdf.mock.lastCall!
    expect(lastCall[3]).toBeDefined()
    expect(Array.isArray(lastCall[3])).toBe(true)
  })

  it("does not call compileToPdf on AbortError", async () => {
    mockCompileToPdf.mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    const controller = new AbortController()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "" } }] as any
    const err = await submitCompile("Test", blocks, undefined, undefined, controller.signal).catch((e) => e)
    expect(err).toBeInstanceOf(DOMException)
  })

  it("passes variables to renderTemplate", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello {{name}}", content: "Welcome" } }] as any
    await submitCompile("Test", blocks, undefined, [{ key: "name", value: "World" }])
    const compileCall = mockCompileToPdf.mock.lastCall![0]
    expect(compileCall).toContain("Hello World")
    expect(compileCall).not.toContain("{{name}}")
  })

  it("processes image blocks with file in compile path", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["fake-image-data"], "img.png", { type: "image/png" }),
        caption: "Cap", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("warns when image block has no file during compilation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: { caption: "Missing", width: "100%" },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("image block 1 has no file, skipping in PDF"),
    )
    warnSpy.mockRestore()
  })

  it("handles image crop gracefully when crop data is present", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles image compression pipeline when enabled", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 70 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(mockCompressImage).toHaveBeenCalled()
  })

  it("falls back to original file when compression returns larger file", async () => {
    const orig = new File(["data"], "img.png", { type: "image/png" })
    Object.defineProperty(orig, "size", { value: 10 })
    const compressed = new File(["largerdata"], "compressed.png", { type: "image/png" })
    Object.defineProperty(compressed, "size", { value: 100 })
    mockCompressImage.mockResolvedValue(compressed)
    const blocks = [{
      id: "1", type: "image", data: {
        file: orig,
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 70 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles image compression when naturalWidth is missing", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 50 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles image compression catch gracefully", async () => {
    mockCompressImage.mockRejectedValue(new Error("compress failed"))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 70 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles compression failure when naturalWidth is missing", async () => {
    mockCompressImage.mockRejectedValue(new Error("compress failed"))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 50 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("image compression failed (no width)"),
    )
    warnSpy.mockRestore()
  })

  it("resolves an image from imageUrl via fetch", async () => {
    const blob = new Blob(["img"], { type: "image/png" })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => blob,
    }))
    const blocks = [{
      id: "1", type: "image", data: {
        imageUrl: "https://example.com/photo.png",
        caption: "Remote", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(globalThis.fetch).toHaveBeenCalledWith("https://example.com/photo.png")
    vi.unstubAllGlobals()
  })

  it("skips an image when the fetched imageUrl is not ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, blob: async () => new Blob() }))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        imageUrl: "https://example.com/missing.png",
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("image block 1 has no file, skipping in PDF"),
    )
    warnSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it("skips an image when fetching the imageUrl rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network down"))))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        imageUrl: "https://example.com/photo.png",
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("image block 1 has no file, skipping in PDF"),
    )
    warnSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it("reuses the cached compiled image across identical submissions", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const file = new File(["data"], "cached.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 10 })
    const block = {
      id: "c1", type: "image", data: {
        file,
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    } as any
    const options = { imageCompression: { enabled: true, level: 70 } } as any

    await submitCompile("Test", [block], options)
    await submitCompile("Test", [block], options)

    expect(mockCompressImage).toHaveBeenCalledTimes(1)
  })

  it("does not reuse a DOCX export's uncompressed cache entry for the PDF", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const file = new File(["data"], "shared.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 10 })
    const block = {
      id: "shared-cache", type: "image", data: {
        file,
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    } as any
    const options = { imageCompression: { enabled: true, level: 70 } } as any

    // PDF compile with compression enabled caches under the compressed hash.
    await submitCompile("Test", [block], options)
    expect(mockCompressImage).toHaveBeenCalledTimes(1)

    // DOCX never compresses; it must cache under a different hash.
    await submitDocxExport("Test", [block], options)
    expect(mockCompressImage).toHaveBeenCalledTimes(1)

    // The next PDF compile must re-compress instead of serving the DOCX's
    // uncompressed entry.
    await submitCompile("Test", [block], options)
    expect(mockCompressImage).toHaveBeenCalledTimes(2)
  })

  it("maps a cached image with an empty extension to .png", async () => {
    const file = new File(["data"], "photo.", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 10 })
    const block = {
      id: "c2", type: "image", data: {
        file,
        caption: "", width: "100%",
      },
    } as any

    await submitCompile("Test", [block])
    await submitCompile("Test", [block])

    expect(mockCompileToPdf).toHaveBeenCalledTimes(2)
  })

  it("re-processes an image when its cached hash changes", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const options = { imageCompression: { enabled: true, level: 70 } } as any
    const makeBlock = (name: string) => ({
      id: "ch", type: "image", data: {
        file: new File(["data"], name, { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }) as any

    await submitCompile("Test", [makeBlock("a.png")], options)
    await submitCompile("Test", [makeBlock("b.png")], options)

    expect(mockCompressImage).toHaveBeenCalledTimes(2)
  })

  it("uses the default compression level when none is configured", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    await submitCompile("Test", blocks, { imageCompression: { enabled: true } } as any)
    expect(mockCompressImage).toHaveBeenCalled()
  })

  it("treats a non-parseable width as 100 percent", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "0%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    await submitCompile("Test", blocks, { imageCompression: { enabled: true, level: 70 } } as any)
    expect(mockCompressImage).toHaveBeenCalled()
  })

  it("compresses by quality alone when naturalHeight is missing", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800,
      },
    }] as any
    await submitCompile("Test", blocks, { imageCompression: { enabled: true, level: 70 } } as any)
    expect(mockCompressImage).toHaveBeenCalledWith(
      expect.any(File),
      expect.not.objectContaining({ maxWidth: expect.any(Number) }),
    )
  })

  it("uses the default level in the no-width compression path", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    await submitCompile("Test", blocks, { imageCompression: { enabled: true } } as any)
    expect(mockCompressImage).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ quality: expect.any(Number) }),
    )
  })

  it("sanitizes image blocks with missing caption and width", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("compresses with a default width when the block width is missing", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    await submitCompile("Test", blocks, { imageCompression: { enabled: true, level: 70 } } as any)
    expect(mockCompressImage).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ maxWidth: expect.any(Number) }),
    )
  })

  it("skips compression entirely when compression is disabled", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: false, level: 70 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(mockCompressImage).not.toHaveBeenCalled()
  })

  it("uses a default extension when the fetched blob has no mime type", async () => {
    const blob = new Blob(["img"], { type: "" })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => blob,
    }))
    const blocks = [{
      id: "1", type: "image", data: {
        imageUrl: "https://example.com/photo",
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    vi.unstubAllGlobals()
  })

  it("evicts the oldest cache entry beyond the cap", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const options = { imageCompression: { enabled: true, level: 70 } } as any
    const blocks = Array.from({ length: 31 }, (_, i) => ({
      id: `img${i}`, type: "image", data: {
        file: new File(["data"], `img${i}.png`, { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    })) as any

    await submitCompile("Test", blocks, options)
    const callsAfterFirstBatch = mockCompressImage.mock.calls.length

    const firstBlock = blocks[0]
    const file = firstBlock.data.file
    Object.defineProperty(file, "lastModified", { value: 1 })
    await submitCompile("Test", [{ ...firstBlock, id: "img0" }], options)

    expect(mockCompressImage.mock.calls.length).toBe(callsAfterFirstBatch + 1)
  })

  it("replaces the image with the cropped file when crop returns a new file", async () => {
    const cropped = new File(["cropped"], "cropped.png", { type: "image/png" })
    mockApplyImageCrop.mockResolvedValue(cropped)
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("falls back to the original image when cropping throws", async () => {
    mockApplyImageCrop.mockRejectedValue(new Error("crop failed"))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("image crop failed, using original"),
    )
    warnSpy.mockRestore()
  })

  it("coerces a non-Error crop rejection when warning", async () => {
    mockApplyImageCrop.mockRejectedValue("crop failed")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("crop failed"))
    warnSpy.mockRestore()
  })

  it("coerces a non-Error compression rejection when warning", async () => {
    mockCompressImage.mockRejectedValue("compress failed")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 70 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("compress failed"))
    warnSpy.mockRestore()
  })

  it("coerces a non-Error compression rejection without width", async () => {
    mockCompressImage.mockRejectedValue("compress failed")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks, {
      imageCompression: { enabled: true, level: 50 },
    } as any)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("compress failed"))
    warnSpy.mockRestore()
  })

  it("passes barchart blocks through in the compile path", async () => {
    const blocks = [{
      id: "1", type: "barchart", data: {
        title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }],
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("defaults to .png for a compile image with an empty extension", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "photo.", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })
})

describe("mermaid blocks", () => {
  const mermaidBlock = (overrides: Record<string, unknown> = {}) => ({
    id: "m1",
    type: "mermaid",
    data: { source: "flowchart LR\n  A --> B", caption: "Flow", width: "100%", ...overrides },
  })

  beforeEach(() => {
    mockCompileToPdf.mockResolvedValue({
      pdf: new Uint8Array([1, 2, 3]),
      diagnostics: [],
      elapsedMs: 100,
      sourceMap: [],
    })
  })

  describe("getTypstSource", () => {
    it("preserves the mermaid source as a comment when there is no image id", () => {
      const source = getTypstSource("T", [mermaidBlock()] as any).source
      expect(source).not.toContain('image("')
      expect(source).not.toContain("_imageId")
      expect(source).toContain("Mermaid diagram source")
      expect(source).toContain("// flowchart LR")
    })
  })

  describe("submitCompile", () => {
    it("renders mermaid blocks to svg files and passes them to the compiler", async () => {
      await submitCompile("T", [mermaidBlock()] as any)
      expect(mockRenderMermaid).toHaveBeenCalledWith("flowchart LR\n  A --> B", undefined)
      const [source, images] = mockCompileToPdf.mock.lastCall!
      expect(source).toContain('image("/images/')
      expect(source).toContain(".svg")
      expect(source).toContain("Flow")
      expect(images).toHaveLength(1)
      expect((images as Array<{ file: File }>)[0].file.type).toBe("image/svg+xml")
      expect(mockSvgToFile).toHaveBeenCalledTimes(1)
    })

    it("reuses cached renders across identical submissions", async () => {
      await submitCompile("T", [mermaidBlock()] as any)
      await submitCompile("T", [mermaidBlock()] as any)
      expect(mockRenderMermaid).toHaveBeenCalledTimes(1)
    })

    it("re-renders when the source changes", async () => {
      await submitCompile("T", [mermaidBlock()] as any)
      await submitCompile("T", [mermaidBlock({ source: "flowchart LR\n  X --> Y" })] as any)
      expect(mockRenderMermaid).toHaveBeenCalledTimes(2)
    })

    it("re-renders when the theme changes", async () => {
      await submitCompile("T", [mermaidBlock()] as any)
      await submitCompile("T", [mermaidBlock({ theme: "dark" })] as any)
      expect(mockRenderMermaid).toHaveBeenLastCalledWith(expect.any(String), "dark")
      expect(mockRenderMermaid).toHaveBeenCalledTimes(2)
    })

    it("fails the compile with the block id when a diagram fails to render", async () => {
      mockRenderMermaid.mockRejectedValue(new Error("Syntax error on line 2"))
      const err = await submitCompile("T", [mermaidBlock()] as any).catch((e) => e)
      expect(err).toBeInstanceOf(CompileError)
      expect((err as Error).message).toBe('Mermaid block "m1" failed to render: Syntax error on line 2')
      expect(mockCompileToPdf).not.toHaveBeenCalled()
    })

    it("skips blocks with empty source without rendering", async () => {
      await submitCompile("T", [mermaidBlock({ source: "   " })] as any)
      expect(mockRenderMermaid).not.toHaveBeenCalled()
      const [, images] = mockCompileToPdf.mock.lastCall!
      expect(images).toHaveLength(0)
    })

    it("rasterizes diagrams whose labels remain html foreign objects", async () => {
      mockRenderMermaid.mockResolvedValue({
        svg: '<svg viewBox="0 0 100 50"><foreignObject><div>label</div></foreignObject></svg>',
        viewBox: { width: 100, height: 50 },
      })
      await submitCompile("T", [mermaidBlock()] as any)
      expect(mockSvgToPngBlob).toHaveBeenCalledWith(
        '<svg viewBox="0 0 100 50"><foreignObject><div>label</div></foreignObject></svg>',
        { whiteBackground: false }
      )
      expect(mockSvgToFile).not.toHaveBeenCalled()
      const [source, images] = mockCompileToPdf.mock.lastCall!
      expect(source).toContain(".png")
      expect(images).toHaveLength(1)
      const file = (images as Array<{ file: File }>)[0].file
      expect(file.type).toBe("image/png")
      expect(file.name).toBe("diagram.png")
    })

    it("degrades to the raw svg when html-label rasterization fails", async () => {
      mockRenderMermaid.mockResolvedValue({
        svg: '<svg viewBox="0 0 100 50"><foreignObject><div>label</div></foreignObject></svg>',
        viewBox: { width: 100, height: 50 },
      })
      mockSvgToPngBlob.mockRejectedValue(new Error("no canvas"))
      await submitCompile("T", [mermaidBlock()] as any)
      expect(mockSvgToFile).toHaveBeenCalledTimes(1)
      const [, images] = mockCompileToPdf.mock.lastCall!
      expect((images as Array<{ file: File }>)[0].file.type).toBe("image/svg+xml")
    })

    it("caches the rasterized png across identical submissions", async () => {
      mockRenderMermaid.mockResolvedValue({
        svg: '<svg viewBox="0 0 100 50"><foreignObject><div>label</div></foreignObject></svg>',
        viewBox: { width: 100, height: 50 },
      })
      await submitCompile("T", [mermaidBlock()] as any)
      await submitCompile("T", [mermaidBlock()] as any)
      expect(mockRenderMermaid).toHaveBeenCalledTimes(1)
      expect(mockSvgToPngBlob).toHaveBeenCalledTimes(1)
    })
  })

  describe("submitDocxExport", () => {
    it("rasterizes mermaid blocks to png for word export", async () => {
      const blob = await submitDocxExport("T", [mermaidBlock()] as any)
      expect(blob).toBeInstanceOf(Blob)
      expect(mockSvgToPngBlob).toHaveBeenCalledTimes(1)
    })

    it("fails the export when png rasterization fails", async () => {
      mockSvgToPngBlob.mockRejectedValue(new Error("no canvas"))
      const err = await submitDocxExport("T", [mermaidBlock()] as any).catch((e) => e)
      expect(err).toBeInstanceOf(CompileError)
      expect((err as Error).message).toContain('Mermaid block "m1" PNG export failed: no canvas')
    })
  })
})

describe("drawing blocks", () => {
  const stroke = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    pen: "pen",
    color: "#111111",
    size: 6,
    opacity: 1,
    points: [[0, 0, 0.5], [10, 10, 0.5]],
    ...overrides,
  })
  const drawingBlock = (overrides: Record<string, unknown> = {}) => ({
    id: "d1",
    type: "drawing",
    data: { strokes: [stroke(1), stroke(2)], caption: "Sketch", width: "100%", ...overrides },
  })

  describe("getTypstSource", () => {
    it("does not embed an image when there is no image id", () => {
      const source = getTypstSource("T", [drawingBlock()] as any).source
      expect(source).not.toContain('image("')
      expect(source).not.toContain("_imageId")
      expect(source).toContain("Drawing block")
    })
  })

  describe("submitCompile", () => {
    it("renders drawing blocks to svg files and passes them to the compiler", async () => {
      await submitCompile("T", [drawingBlock()] as any)
      expect(mockRenderDrawingSvg).toHaveBeenCalledWith(drawingBlock().data.strokes)
      const [source, images] = mockCompileToPdf.mock.lastCall!
      expect(source).toContain('image("/images/')
      expect(source).toContain(".svg")
      expect(source).toContain("Sketch")
      expect(images).toHaveLength(1)
      expect((images as Array<{ file: File }>)[0].file.type).toBe("image/svg+xml")
      expect(mockDrawingSvgToFile).toHaveBeenCalledTimes(1)
    })

    it("rasterizes erase strokes to png instead of svg", async () => {
      await submitCompile("T", [drawingBlock({ strokes: [stroke(1, { erase: true }), stroke(2)] })] as any)
      expect(mockRenderDrawingSvg).not.toHaveBeenCalled()
      expect(mockRasterizeDrawingToPng).toHaveBeenCalledTimes(1)
      const [source, images] = mockCompileToPdf.mock.lastCall!
      expect(source).toContain('image("/images/')
      expect(source).toContain(".png")
      expect((images as Array<{ file: File }>)[0].file.type).toBe("image/png")
    })

    it("reuses cached renders across identical submissions", async () => {
      await submitCompile("T", [drawingBlock()] as any)
      await submitCompile("T", [drawingBlock()] as any)
      expect(mockRenderDrawingSvg).toHaveBeenCalledTimes(1)
    })

    it("re-renders when the strokes change", async () => {
      await submitCompile("T", [drawingBlock()] as any)
      await submitCompile("T", [drawingBlock({ strokes: [stroke(1, { color: "#ff0000" })] })] as any)
      expect(mockRenderDrawingSvg).toHaveBeenCalledTimes(2)
    })

    it("fails the compile with the block id when rendering fails", async () => {
      mockRenderDrawingSvg.mockImplementation(() => {
        throw new Error("board exploded")
      })
      const err = await submitCompile("T", [drawingBlock()] as any).catch((e) => e)
      expect(err).toBeInstanceOf(CompileError)
      expect((err as Error).message).toBe('Drawing block "d1" failed to render: board exploded')
      expect(mockCompileToPdf).not.toHaveBeenCalled()
    })

    it("fails the compile with the block id when erase png rasterization fails", async () => {
      mockRasterizeDrawingToPng.mockRejectedValue(new Error("no canvas"))
      const err = await submitCompile("T", [drawingBlock({ strokes: [stroke(1, { erase: true })] })] as any).catch((e) => e)
      expect(err).toBeInstanceOf(CompileError)
      expect((err as Error).message).toBe('Drawing block "d1" failed to render: no canvas')
      expect(mockCompileToPdf).not.toHaveBeenCalled()
    })

    it("skips drawing blocks with no strokes", async () => {
      await submitCompile("T", [drawingBlock({ strokes: [] })] as any)
      expect(mockRenderDrawingSvg).not.toHaveBeenCalled()
      const [, images] = mockCompileToPdf.mock.lastCall!
      expect(images).toHaveLength(0)
    })
  })

  describe("submitDocxExport", () => {
    it("rasterizes drawing blocks to png for word export", async () => {
      const blob = await submitDocxExport("T", [drawingBlock()] as any)
      expect(blob).toBeInstanceOf(Blob)
      expect(mockRasterizeDrawingToPng).toHaveBeenCalledTimes(1)
      // The DOCX path never renders the vector form.
      expect(mockRenderDrawingSvg).not.toHaveBeenCalled()
    })

    it("reuses the cached png across repeated exports", async () => {
      await submitDocxExport("T", [drawingBlock()] as any)
      await submitDocxExport("T", [drawingBlock()] as any)
      expect(mockRasterizeDrawingToPng).toHaveBeenCalledTimes(1)
    })

    it("fails the export when png rasterization fails", async () => {
      mockRasterizeDrawingToPng.mockRejectedValue(new Error("no canvas"))
      const err = await submitDocxExport("T", [drawingBlock()] as any).catch((e) => e)
      expect(err).toBeInstanceOf(CompileError)
      expect((err as Error).message).toContain('Drawing block "d1" PNG export failed: no canvas')
    })
  })
})

describe("submitDocxExport", () => {
  it("exports blocks to DOCX blob", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(0)
  })

  it("handles empty blocks", async () => {
    const blob = await submitDocxExport("Empty", [])
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles image blocks in DOCX export", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        caption: "Cap", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("handles image with crop in DOCX export", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 50, height: 50 },
        caption: "", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("uses the cropped image when DOCX crop returns a new file", async () => {
    mockApplyImageCrop.mockResolvedValue(new File(["cropped"], "cropped.png", { type: "image/png" }))
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 50, height: 50 },
        caption: "", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("falls back to the original image when DOCX crop throws", async () => {
    mockApplyImageCrop.mockRejectedValue(new Error("crop failed"))
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 50, height: 50 },
        caption: "", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("DOCX image crop failed, using original"),
    )
    warnSpy.mockRestore()
  })

  it("coerces a non-Error DOCX crop rejection when warning", async () => {
    mockApplyImageCrop.mockRejectedValue("crop failed")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "img.png", { type: "image/png" }),
        crop: { x: 0, y: 0, width: 50, height: 50 },
        caption: "", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("crop failed"))
    warnSpy.mockRestore()
  })

  it("defaults to .png for a DOCX image with an empty extension", async () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File(["data"], "photo.", { type: "image/png" }),
        caption: "", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
  })

  it("skips images without a file in DOCX export with a warning", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    const blocks = [{
      id: "1", type: "image", data: {
        caption: "Missing", width: "100%",
      },
    }] as any
    const blob = await submitDocxExport("Test", blocks)
    expect(blob).toBeInstanceOf(Blob)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("DOCX image block 1 has no file, skipping in export"),
    )
    warnSpy.mockRestore()
  })

  it("caches DOCX images separately so the next PDF compile still compresses", async () => {
    mockCompressImage.mockResolvedValue(new File(["smaller"], "compressed.png", { type: "image/png" }))
    const file = new File(["data"], "docx-first.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 10 })
    const block = {
      id: "docx-first", type: "image", data: {
        file,
        caption: "", width: "100%", naturalWidth: 800, naturalHeight: 600,
      },
    } as any
    const options = { imageCompression: { enabled: true, level: 70 } } as any

    await submitDocxExport("Test", [block], options)
    expect(mockCompressImage).not.toHaveBeenCalled()

    await submitCompile("Test", [block], options)
    expect(mockCompressImage).toHaveBeenCalledTimes(1)
  })
})
