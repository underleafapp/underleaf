import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { handlers, testDb } from "@/test/msw-handlers"
import { getTypstSource, defaultPdfOptions } from "@/lib/api"
import { validateBlocks } from "@/lib/validation"
import { getTargetWidth, qualityFromLevel } from "@/lib/image-compression"
import type { Block, VariableDefinition } from "@/types/block"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Flow 2: Compilation Pipeline", () => {
  it("getTypstSource produces valid Typst source for basic blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "Intro", content: "Hello world" } },
      { id: "b2", type: "section" as any, name: undefined, disabled: false, data: { heading: "Methods", content: "We did stuff" } },
    ]
    const result = getTypstSource("Test Doc", blocks, defaultPdfOptions)
    expect(result.source).toBeTruthy()
    expect(result.source).toContain("Intro")
    expect(result.source).toContain("Hello world")
    expect(result.sourceMap).toBeDefined()
  })

  it("getTypstSource includes the cover page from pdfOptions", () => {
    const blocks: Block[] = []
    const result = getTypstSource("Cover Test", blocks, {
      ...defaultPdfOptions,
      coverPage: { enabled: true, title: "My Paper", author: "Dr. Smith", subject: "", date: "", college: "", registrationNumber: "", lines: [], variant: "centered" },
    })
    expect(result.source).toContain("My Paper")
    expect(result.source).toContain("Dr. Smith")
  })

  it("getTypstSource includes code blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "code" as any, name: undefined, disabled: false, data: { language: "python", code: "print('hello')" } },
    ]
    const result = getTypstSource("Code Test", blocks, defaultPdfOptions)
    expect(result.source).toContain("print('hello')")
  })

  it("getTypstSource excludes disabled blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "Visible", content: "" } },
      { id: "b2", type: "section" as any, name: undefined, disabled: true, data: { heading: "Hidden", content: "" } },
    ]
    const result = getTypstSource("Disabled Test", blocks, defaultPdfOptions)
    expect(result.source).toContain("Visible")
    expect(result.source).not.toContain("Hidden")
  })

  it("getTypstSource includes math blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "math" as any, name: undefined, disabled: false, data: { equation: "E = mc^2", isBlock: true, caption: "" } },
    ]
    const result = getTypstSource("Math Test", blocks, defaultPdfOptions)
    expect(result.source).toBeTruthy()
    expect(result.source.length).toBeGreaterThan(0)
  })

  it("getTypstSource includes table blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "table" as any, name: undefined, disabled: false, data: { headers: ["Name", "Value"], rows: [["A", "1"], ["B", "2"]], caption: "" } },
    ]
    const result = getTypstSource("Table Test", blocks, defaultPdfOptions)
    expect(result.source).toBeTruthy()
  })

  it("getTypstSource throws on invalid blocks", async () => {
    const { CompileError } = await import("@/lib/typst")
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "", content: "" } },
    ]
    vi.spyOn(await import("@/lib/validation"), "validateBlocks").mockReturnValueOnce({
      valid: false, errors: { b1: "Missing content" },
    })
    expect(() => getTypstSource("Invalid", blocks, defaultPdfOptions)).toThrow(CompileError)
    vi.spyOn(await import("@/lib/validation"), "validateBlocks").mockRestore()
  })

  it("getTypstSource with variables passes them through", () => {
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "Var Test", content: "" } },
    ]
    const vars: VariableDefinition[] = [{ key: "name", value: "World" }]
    const result = getTypstSource("Var Test", blocks, defaultPdfOptions, vars)
    expect(result.source).toBeTruthy()
  })
})

describe("Image Processing", () => {
  it("getTargetWidth returns positive width from percentage", () => {
    const width = getTargetWidth(50, 1024, 500)
    expect(width).toBeGreaterThan(0)
  })

  it("qualityFromLevel returns quality for small images", () => {
    const q = qualityFromLevel(70, 100_000)
    expect(q).toBeGreaterThan(0)
    expect(q).toBeLessThanOrEqual(1)
  })

  it("qualityFromLevel returns lower quality for large images", () => {
    const qSmall = qualityFromLevel(70, 100_000)
    const qLarge = qualityFromLevel(70, 5_000_000)
    expect(qLarge).toBeLessThanOrEqual(qSmall)
  })
})

describe("Flow 14: DOCX Export", () => {
  it("exports empty draft returns blob", async () => {
    const { submitDocxExport } = await import("@/lib/api")
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "Hello", content: "World" } },
    ]
    const blob = await submitDocxExport("Test Doc", blocks, defaultPdfOptions)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.size).toBeGreaterThan(0)
  })
})

describe("Block Validation", () => {
  it("validates blocks with enforceMandatory flag", () => {
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "", content: "" } },
    ]
    const result = validateBlocks(blocks)
    expect(typeof result.valid).toBe("boolean")
    expect(result.errors).toBeDefined()
  })

  it("passes valid blocks", () => {
    const blocks: Block[] = [
      { id: "b1", type: "section" as any, name: undefined, disabled: false, data: { heading: "H1", content: "C1" } },
    ]
    const result = validateBlocks(blocks)
    expect(result.valid).toBe(true)
  })
})

describe("Template Registry", () => {
  it("all built-in templates produce valid block sets", async () => {
    const { getBuiltInTemplates, createDefaultBlocks } = await import("@/lib/template-registry")
    const templates = getBuiltInTemplates()
    for (const tmpl of templates) {
      const blocks = createDefaultBlocks(tmpl)
      expect(Array.isArray(blocks)).toBe(true)
      for (const block of blocks) {
        expect(block.id).toBeTruthy()
        expect(block.type).toBeTruthy()
      }
    }
  })

  it("unknown template ID falls back to blank", async () => {
    const { getTemplate } = await import("@/lib/template-registry")
    const tmpl = getTemplate("non-existent-template-id")
    expect(tmpl.id).toBe("blank")
  })

  it("createDefaultBlocks handles empty initialBlocks", async () => {
    const { createDefaultBlocks } = await import("@/lib/template-registry")
    const blocks = createDefaultBlocks({ id: "empty", name: "Empty", initialBlocks: [] } as any)
    expect(blocks).toEqual([])
  })
})
