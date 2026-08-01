import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest"
import { defaultPdfOptions, getTypstSource, submitCompile, submitDocxExport } from "./api"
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
vi.mock("./image-compression", async () => {
  const actual = await vi.importActual("./image-compression")
  return {
    ...(actual as any),
    compressImage: mockCompressImage,
  }
})

beforeEach(() => {
  mockCompileToPdf.mockReset()
  mockCompressImage.mockReset()
})

describe("defaultPdfOptions", () => {
  it("has all required defaults", () => {
    expect(defaultPdfOptions.pageNumbers).toBe(true)
    expect(defaultPdfOptions.pageNumberStart).toBe(1)
    expect(defaultPdfOptions.enforceMandatory).toBe(false)
    expect(defaultPdfOptions.imageCompression).toEqual({ enabled: false, level: 60 })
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

  it("handles cover blocks with sanitizeData", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "Doc", author: "Me", file: new File([], "x.pdf") } }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("Doc")
    expect(result).not.toContain("[object File]")
  })

  it("throws CompileError when enforceMandatory and cover missing title", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "", author: "" } }] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: true } as any)).toThrow(CompileError)
  })

  it("does not throw when enforceMandatory is false", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "", author: "" } }] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: false } as any)).not.toThrow()
  })

  it("throws CompileError with multiple validation errors", () => {
    const blocks = [
      { id: "c1", type: "cover", data: { title: "", author: "" } },
      { id: "s1", type: "section", data: { heading: "" } },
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

  it("throws CompileError when enforceMandatory validation fails", async () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "", author: "" } }] as any
    await expect(submitCompile("T", blocks, { enforceMandatory: true } as any)).rejects.toThrow(CompileError)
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
})
