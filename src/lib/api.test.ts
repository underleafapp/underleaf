import { describe, it, expect, vi } from "vitest"
import { defaultPdfOptions, getTypstSource, submitCompile } from "./api"
import { CompileError } from "./typst"

const { mockCompileToPdf } = vi.hoisted(() => ({
  mockCompileToPdf: vi.fn().mockResolvedValue({
    pdf: new Uint8Array([1, 2, 3]),
    diagnostics: [],
    elapsedMs: 100,
  }),
}))
vi.mock("./typst", async () => {
  const actual = await vi.importActual("./typst")
  return {
    ...actual as any,
    compileToPdf: mockCompileToPdf,
  }
})

describe("defaultPdfOptions", () => {
  it("has all required defaults", () => {
    expect(defaultPdfOptions.pageNumbers).toBe(true)
    expect(defaultPdfOptions.pageNumberStart).toBe(1)
    expect(defaultPdfOptions.header).toBe(false)
    expect(defaultPdfOptions.footer).toBe(true)
    expect(defaultPdfOptions.syntaxHighlighting).toBe(true)
    expect(defaultPdfOptions.margin).toBe("normal")
    expect(defaultPdfOptions.paperSize).toBe("a4")
  })
})

describe("getTypstSource", () => {
  it("generates source for section block", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello", content: "World" } }] as any
    const result = getTypstSource("Test", blocks).source
    expect(result).toContain("= Hello")
    expect(result).toContain("World")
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

  it("passes pdfOptions to renderTemplate", () => {
    const result = getTypstSource("T", [], { margin: "compact" } as any).source
    expect(result).toContain("1.5cm")
  })

  it("passes cover block fields through sanitizeData", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "Doc", author: "Me" } }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("Doc")
  })

  it("throws CompileError when enforceMandatory and cover missing title", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "", author: "" } }] as any
    expect(() => getTypstSource("T", blocks, { enforceMandatory: true } as any)).toThrow(CompileError)
  })

  it("handles empty blocks array without error", () => {
    expect(() => getTypstSource("Empty Doc", [])).not.toThrow()
  })

  it("includes cover block data in output", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "Cover Title" } }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain("Cover Title")
  })

  it("maps image file extension correctly", () => {
    const blocks = [{
      id: "1", type: "image", data: {
        file: new File([""], "photo.jpeg", { type: "image/jpeg" }),
        preview: "", caption: "C",
      },
    }] as any
    const result = getTypstSource("T", blocks).source
    expect(result).toContain(".jpeg")
  })

  it("resolves variables in block data", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello {{name}}", content: "Welcome" } }] as any
    const variables = [{ key: "name", value: "World" }]
    const result = getTypstSource("Test", blocks, undefined, variables)
    expect(result.source).toContain("Hello World")
    expect(result.source).not.toContain("{{name}}")
  })
})

describe("submitCompile", () => {
  it("compiles blocks successfully", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
    expect(result.elapsedMs).toBe(100)
  })

  it("throws CompileError when enforceMandatory and cover missing title", async () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "", author: "" } }] as any
    await expect(submitCompile("T", blocks, { enforceMandatory: true } as any)).rejects.toThrow(CompileError)
  })

  it("accepts AbortSignal", async () => {
    mockCompileToPdf.mockResolvedValueOnce({
      pdf: new Uint8Array([1, 2, 3]),
      diagnostics: [],
      elapsedMs: 100,
    })
    const controller = new AbortController()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    const result = await submitCompile("Test", blocks, undefined, undefined, controller.signal)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("respects cancelled AbortSignal", async () => {
    mockCompileToPdf.mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    const controller = new AbortController()
    controller.abort()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any
    await expect(submitCompile("Test", blocks, undefined, undefined, controller.signal)).rejects.toThrow()
  })

  it("handles barchart blocks as passthrough", async () => {
    const blocks = [{ id: "1", type: "barchart", disabled: false, data: { title: "Chart", labels: ["A"], datasets: [{ label: "S", data: [1] }] } }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles image blocks with file in compile path", async () => {
    const blocks = [{ id: "1", type: "image", data: { file: new File([""], "img.png", { type: "image/png" }), caption: "Cap" } }] as any
    const result = await submitCompile("Test", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("handles disabled blocks in compile path", async () => {
    const blocks = [
      { id: "1", type: "section", disabled: true, data: { heading: "Hidden", content: "" } },
      { id: "2", type: "section", data: { heading: "Visible", content: "" } },
    ] as any
    const result = await submitCompile("T", blocks)
    expect(result.pdf).toBeInstanceOf(Uint8Array)
  })

  it("attaches sourceMap when compileToPdf throws CompileError", async () => {
    mockCompileToPdf.mockRejectedValueOnce(new CompileError("Typst compilation failed"))
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "Content" } }] as any

    const err = await submitCompile("Test", blocks).catch((e) => e)

    expect(err.__sourceMap).toBeDefined()
    expect(Array.isArray(err.__sourceMap)).toBe(true)
    expect(err.__sourceMap[0]).toHaveProperty("blockId")
  })

  it("does not attach sourceMap on AbortError", async () => {
    mockCompileToPdf.mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    const controller = new AbortController()
    const blocks = [{ id: "1", type: "section", data: { heading: "Hi", content: "" } }] as any

    const err = await submitCompile("Test", blocks, undefined, undefined, controller.signal).catch((e) => e)

    expect(err.__sourceMap).toBeUndefined()
  })

  it("passes variables to renderTemplate", async () => {
    const blocks = [{ id: "1", type: "section", data: { heading: "Hello {{name}}", content: "Welcome to {{place}}" } }] as any
    const variables = [
      { key: "name", value: "World" },
      { key: "place", value: "Earth" },
    ]
    await submitCompile("Test", blocks, undefined, variables)

    const compileCall = mockCompileToPdf.mock.lastCall![0]
    expect(compileCall).toContain("Hello World")
    expect(compileCall).toContain("Welcome to Earth")
    expect(compileCall).not.toContain("{{name}}")
  })
})
