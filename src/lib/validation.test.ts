import { describe, it, expect } from "vitest"
import {
  CoverPageSchema,
  SectionBlockSchema,
  CodeBlockSchema,
  ImageBlockSchema,
  StoredImageBlockSchema,
  TableBlockSchema,
  TocBlockSchema,
  AppendixBlockSchema,
  HrBlockSchema,
  PageBreakBlockSchema,
  MathBlockSchema,
  BarChartBlockSchema,
  MermaidBlockSchema,
  DrawingBlockSchema,
  CalloutBlockSchema,
  BlockquoteBlockSchema,
  DefinitionBlockSchema,
  BlockSchema,
  BlockTypeEnum,
  PdfOptionsSchema,
  validateBlocks,
  validatePdfOptions,
  validateImageFile,
  validateChartData,
  validateUnderleafFile,
  StoredBlockSchema,
} from "./validation"
import { TEXT_FONT_BLOCK_TYPES } from "@/types/block"

describe("BlockTypeEnum", () => {
  it("accepts all valid block types", () => {
    const types = ["heading", "paragraph", "section", "code", "image", "table", "toc", "appendix", "hr", "pagebreak", "math", "barchart", "mermaid", "drawing", "callout", "blockquote", "definition", "list"]
    for (const t of types) {
      expect(BlockTypeEnum.parse(t)).toBe(t)
    }
  })

  it("rejects invalid block type", () => {
    expect(() => BlockTypeEnum.parse("invalid")).toThrow()
  })
})

describe("CoverPageSchema", () => {
  const valid = { enabled: true, title: "T", author: "A", subject: "S", date: "2024", college: "C", registrationNumber: "R", lines: [{ label: "L", value: "V" }] }

  it("accepts valid cover config", () => {
    expect(CoverPageSchema.parse(valid)).toEqual(valid)
  })

  it("accepts empty strings and defaults enabled to false", () => {
    const parsed = CoverPageSchema.parse({ title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] })
    expect(parsed.enabled).toBe(false)
  })

  it("accepts optional variant enum values", () => {
    expect(CoverPageSchema.parse({ ...valid, variant: "academic" }).variant).toBe("academic")
  })

  it("rejects an unknown variant", () => {
    expect(() => CoverPageSchema.parse({ ...valid, variant: "wild" })).toThrow()
  })

  it("is wired into PdfOptionsSchema as an optional field", () => {
    const parsed = PdfOptionsSchema.parse({ coverPage: valid })
    expect(parsed.coverPage).toEqual(valid)
    expect(PdfOptionsSchema.parse({}).coverPage).toBeUndefined()
  })
})

describe("SectionBlockSchema", () => {
  it("accepts valid data", () => {
    expect(SectionBlockSchema.parse({ heading: "H", content: "C" })).toBeDefined()
  })

  it("accepts optional fields", () => {
    const result = SectionBlockSchema.parse({ heading: "H", content: "C", variant: "decorative", level: 2, alignment: "center", accentColor: "#ff0000" })
    expect(result.variant).toBe("decorative")
    expect(result.level).toBe(2)
    expect(result.alignment).toBe("center")
    expect(result.accentColor).toBe("#ff0000")
  })

  it("rejects invalid level (0)", () => {
    expect(() => SectionBlockSchema.parse({ heading: "H", content: "C", level: 0 })).toThrow()
  })

  it("rejects invalid level (7)", () => {
    expect(() => SectionBlockSchema.parse({ heading: "H", content: "C", level: 7 })).toThrow()
  })

  it("rejects invalid alignment", () => {
    expect(() => SectionBlockSchema.parse({ heading: "H", content: "C", alignment: "top" })).toThrow()
  })
})

describe("CodeBlockSchema", () => {
  it("accepts valid code block", () => {
    expect(CodeBlockSchema.parse({ language: "ts", code: "const x = 1" })).toBeDefined()
  })

  it("accepts optional variant", () => {
    expect(CodeBlockSchema.parse({ language: "ts", code: "", variant: "terminal" }).variant).toBe("terminal")
  })
})

describe("ImageBlockSchema", () => {
  it("accepts valid image block", () => {
    expect(ImageBlockSchema.parse({ preview: "", caption: "C", width: "50%" })).toBeDefined()
  })

  it("accepts optional alignment and borderRadius", () => {
    const result = ImageBlockSchema.parse({ preview: "", caption: "", width: "100%", alignment: "center", borderRadius: 10 })
    expect(result.alignment).toBe("center")
    expect(result.borderRadius).toBe(10)
  })

  it("rejects borderRadius < 0", () => {
    expect(() => ImageBlockSchema.parse({ preview: "", caption: "", width: "100%", borderRadius: -1 })).toThrow()
  })

  it("rejects borderRadius > 50", () => {
    expect(() => ImageBlockSchema.parse({ preview: "", caption: "", width: "100%", borderRadius: 51 })).toThrow()
  })

  it("accepts crop rect", () => {
    const r = ImageBlockSchema.parse({
      preview: "", caption: "", width: "100%",
      crop: { x: 0, y: 0, width: 1, height: 1 },
    })
    expect(r.crop).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })
})

describe("TableBlockSchema", () => {
  it("accepts valid table", () => {
    expect(TableBlockSchema.parse({ caption: "C", headers: ["A", "B"], rows: [["1", "2"]], showHeader: true })).toBeDefined()
  })

  it("defaults showHeader to undefined", () => {
    const r = TableBlockSchema.parse({ caption: "", headers: [], rows: [] })
    expect(r.showHeader).toBeUndefined()
  })
})

describe("TocBlockSchema", () => {
  it("accepts valid TOC", () => {
    expect(TocBlockSchema.parse({ title: "Contents" })).toBeDefined()
  })
})

describe("AppendixBlockSchema", () => {
  it("accepts valid appendix", () => {
    expect(AppendixBlockSchema.parse({ title: "A", content: "C" })).toBeDefined()
  })
})

describe("HrBlockSchema", () => {
  it("accepts empty HR data", () => {
    expect(HrBlockSchema.parse({})).toBeDefined()
  })
})

describe("PageBreakBlockSchema", () => {
  it("accepts empty pagebreak data", () => {
    expect(PageBreakBlockSchema.parse({})).toBeDefined()
  })
})

describe("MathBlockSchema", () => {
  it("accepts valid math", () => {
    expect(MathBlockSchema.parse({ equation: "x^2", isBlock: true, caption: "C" })).toBeDefined()
  })

  it("accepts inline math", () => {
    expect(MathBlockSchema.parse({ equation: "x", isBlock: false, caption: "" })).toBeDefined()
  })
})

describe("BarChartBlockSchema", () => {
  const valid = { title: "T", labels: ["A"], datasets: [{ label: "S", data: [1] }], caption: "C" }

  it("accepts valid chart", () => {
    expect(BarChartBlockSchema.parse(valid)).toBeDefined()
  })

  it("defaults colors to []", () => {
    const r = BarChartBlockSchema.parse(valid)
    expect(r.colors).toEqual([])
  })
})

describe("BlockSchema", () => {
  it("accepts all block types via discriminated union", () => {
    expect(BlockSchema.parse({ id: "1", type: "heading", data: { text: "", level: 1 } })).toBeDefined()
    expect(BlockSchema.parse({ id: "2", type: "paragraph", data: { content: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "3", type: "section", data: { heading: "", content: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "4", type: "code", data: { language: "", code: "", caption: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "5", type: "image", data: { preview: "", caption: "", width: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "6", type: "table", data: { caption: "", headers: [], rows: [] } })).toBeDefined()
    expect(BlockSchema.parse({ id: "7", type: "toc", data: { title: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "8", type: "appendix", data: { title: "", content: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "9", type: "hr", data: {} })).toBeDefined()
    expect(BlockSchema.parse({ id: "10", type: "pagebreak", data: {} })).toBeDefined()
    expect(BlockSchema.parse({ id: "11", type: "math", data: { equation: "", isBlock: false, caption: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "12", type: "barchart", data: { title: "", labels: [], datasets: [], caption: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "13", type: "mermaid", data: { source: "flowchart LR\nA-->B", caption: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "14", type: "definition", data: { term: "", definition: "", variant: "inline" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "15", type: "drawing", data: { strokes: [], caption: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "16", type: "callout", data: { content: "", variant: "info" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "17", type: "blockquote", data: { quote: "" } })).toBeDefined()
    expect(BlockSchema.parse({ id: "18", type: "list", data: { items: [""], ordered: false } })).toBeDefined()
  })

  it("accepts mermaid via StoredBlockSchema", () => {
    expect(StoredBlockSchema.parse({ id: "1", type: "mermaid", data: { source: "sequenceDiagram\nA->>B: hi", theme: "neutral" } })).toBeDefined()
  })

  it("accepts drawing via StoredBlockSchema", () => {
    expect(StoredBlockSchema.parse({ id: "1", type: "drawing", data: { strokes: [{ id: 1, pen: "pen", color: "#111111", size: 6, opacity: 1, points: [[0, 0, 0.5]] }] } })).toBeDefined()
  })

  it("rejects unknown block type", () => {
    expect(() => BlockSchema.parse({ id: "1", type: "unknown", data: {} })).toThrow()
  })
})

describe("MermaidBlockSchema", () => {
  it("applies defaults for missing fields", () => {
    const result = MermaidBlockSchema.parse({ source: "flowchart LR" })
    expect(result.caption).toBe("")
    expect(result.alignment).toBe("center")
    expect(result.width).toBe("100%")
  })

  it("accepts an optional theme", () => {
    expect(MermaidBlockSchema.parse({ source: "x", theme: "dark" }).theme).toBe("dark")
  })

  it("rejects an invalid theme", () => {
    expect(() => MermaidBlockSchema.parse({ source: "x", theme: "banana" })).toThrow()
  })

  it("rejects invalid alignment", () => {
    expect(() => MermaidBlockSchema.parse({ source: "x", alignment: "middle" })).toThrow()
  })

  it("rejects non-string source", () => {
    expect(() => MermaidBlockSchema.parse({ source: 42 })).toThrow()
  })
})

describe("DrawingBlockSchema", () => {
  const validStrokes = [
    { id: 1, pen: "pen", color: "#111111", size: 6, opacity: 1, points: [[0, 0, 0.5], [10, 10, 0.5]] },
  ]

  it("applies defaults for missing fields", () => {
    const result = DrawingBlockSchema.parse({})
    expect(result.strokes).toEqual([])
    expect(result.caption).toBe("")
    expect(result.alignment).toBe("center")
    expect(result.width).toBe("100%")
  })

  it("accepts valid stroke data", () => {
    expect(DrawingBlockSchema.parse({ strokes: validStrokes })).toBeDefined()
  })

  it("accepts an optional label and alignment", () => {
    const result = DrawingBlockSchema.parse({ strokes: [], alignment: "left", width: "50%", label: "fig:sketch" })
    expect(result.alignment).toBe("left")
    expect(result.width).toBe("50%")
    expect(result.label).toBe("fig:sketch")
  })

  it("rejects invalid alignment", () => {
    expect(() => DrawingBlockSchema.parse({ strokes: [], alignment: "middle" })).toThrow()
  })

  it("rejects non-array strokes", () => {
    expect(() => DrawingBlockSchema.parse({ strokes: "garbage" })).toThrow()
  })

  it("accepts any numeric id, matching the renderer's tolerance", () => {
    expect(DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], id: 0 }] })).toBeDefined()
    expect(DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], id: -3 }] })).toBeDefined()
  })

  it("accepts two-coordinate points and extra coordinates, matching the renderer", () => {
    expect(DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [[0, 0], [10, 10]] }] })).toBeDefined()
    expect(DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [[0, 0, 0.5, 0.1]] }] })).toBeDefined()
  })

  it("rejects a stroke with malformed points", () => {
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [] }] })).toThrow()
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [[0]] }] })).toThrow()
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [["x", 0, 0.5]] }] })).toThrow()
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], points: [[0, Number.NaN, 0.5]] }] })).toThrow()
  })

  it("rejects a stroke with a non-finite size or opacity", () => {
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], size: Number.NaN }] })).toThrow()
    expect(() => DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], opacity: Number.POSITIVE_INFINITY }] })).toThrow()
  })

  it("preserves unknown stroke fields for forward compatibility", () => {
    const result = DrawingBlockSchema.parse({ strokes: [{ ...validStrokes[0], pressure: 0.4, tilt: 10 }] })
    expect((result.strokes[0] as any).pressure).toBe(0.4)
  })
})

describe("PdfOptionsSchema", () => {
  it("applies defaults for missing fields", () => {
    const r = PdfOptionsSchema.parse({})
    expect(r.pageNumbers).toBe(true)
    expect(r.pageNumberStart).toBe(1)
    expect(r.margin).toBeUndefined()
    expect(r.lineNumbers).toBe(false)
  })

  it("rejects invalid hex color", () => {
    expect(() => PdfOptionsSchema.parse({ accentColor: "not-a-color" })).toThrow()
  })

  it("accepts valid hex color", () => {
    expect(PdfOptionsSchema.parse({ accentColor: "#ff0000" }).accentColor).toBe("#ff0000")
  })

  it("rejects pageNumberStart < 1", () => {
    expect(() => PdfOptionsSchema.parse({ pageNumberStart: 0 })).toThrow()
  })

  it("rejects pageNumberOffset < 0", () => {
    expect(() => PdfOptionsSchema.parse({ pageNumberOffset: -1 })).toThrow()
  })

  it("rejects empty prefix strings", () => {
    expect(() => PdfOptionsSchema.parse({ figureLabelPrefix: "" })).toThrow()
    expect(() => PdfOptionsSchema.parse({ tableLabelPrefix: "" })).toThrow()

    expect(() => PdfOptionsSchema.parse({ mathLabelPrefix: "" })).toThrow()
  })
})

describe("validateBlocks", () => {
  it("returns valid for empty blocks", () => {
    expect(validateBlocks([])).toEqual({ valid: true, errors: {} })
  })

  it("skips disabled blocks", () => {
    const blocks = [{ id: "1", type: "section", disabled: true, data: { heading: "" } }] as any
    expect(validateBlocks(blocks)).toEqual({ valid: true, errors: {} })
  })

  it("detects invalid block data", () => {
    const blocks = [{ id: "1", type: "section", data: { heading: 123 } }] as any
    const result = validateBlocks(blocks)
    expect(result.valid).toBe(false)
    expect(result.errors["1"]).toBeDefined()
  })
})

describe("validatePdfOptions", () => {
  it("returns empty errors for valid options", () => {
    expect(validatePdfOptions({} as any)).toEqual({})
  })

  it("returns error for invalid options", () => {
    const errs = validatePdfOptions({ pageNumberStart: 0 } as any)
    expect(Object.keys(errs).length).toBeGreaterThan(0)
  })
})

describe("validateImageFile", () => {
  it("returns null for valid file", () => {
    const file = new File([""], "test.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 1000 })
    expect(validateImageFile(file)).toBeNull()
  })

  it("returns error for oversized file", () => {
    const file = new File([""], "test.png", { type: "image/png" })
    Object.defineProperty(file, "size", { value: 21 * 1024 * 1024 })
    expect(validateImageFile(file)).toContain("20MB")
  })

  it("returns error for unsupported type", () => {
    const file = new File([""], "test.bmp", { type: "image/bmp" })
    Object.defineProperty(file, "size", { value: 1000 })
    expect(validateImageFile(file)).toContain("Unsupported")
  })
})

describe("validateChartData", () => {
  it("returns null for valid chart data", () => {
    expect(validateChartData(["A"], [{ label: "S", data: [1] }])).toBeNull()
  })

  it("returns error for empty labels", () => {
    expect(validateChartData([], [{ label: "S", data: [] }])).toContain("label")
  })

  it("returns error for empty datasets", () => {
    expect(validateChartData(["A"], [])).toContain("dataset")
  })

  it("returns error for dataset without label", () => {
    expect(validateChartData(["A"], [{ label: " ", data: [1] }])).toContain("label")
  })

  it("returns error for mismatched data length", () => {
    expect(validateChartData(["A", "B"], [{ label: "S", data: [1] }])).toContain("2 data points")
  })

  it("returns a label error instead of throwing when a dataset label is missing or not a string", () => {
    expect(() => validateChartData(["A"], [{ label: undefined as unknown as string, data: [1] }])).not.toThrow()
    expect(validateChartData(["A"], [{ label: undefined as unknown as string, data: [1] }])).toContain("label")
    expect(validateChartData(["A"], [{ label: 42 as unknown as string, data: [1] }])).toContain("label")
  })

  it("returns an error instead of throwing when dataset data is missing", () => {
    expect(() => validateChartData(["A"], [{ label: "S", data: undefined as unknown as number[] }])).not.toThrow()
    expect(validateChartData(["A"], [{ label: "S", data: undefined as unknown as number[] }])).toContain("data points")
  })
})

describe("validateUnderleafFile", () => {
  const minimalFile = {
    version: 1,
    title: "Test",
    blocks: [],
    pdfOptions: {},
    images: {},
    metadata: { createdAt: 1000, updatedAt: 1000 },
  }

  it("accepts a valid minimal file", () => {
    const result = validateUnderleafFile(minimalFile)
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.data.title).toBe("Test")
    }
  })

  it("accepts a file with format field", () => {
    const result = validateUnderleafFile({ ...minimalFile, format: "underleaf" })
    expect(result.valid).toBe(true)
  })

  it("rejects a file with wrong format", () => {
    const result = validateUnderleafFile({ ...minimalFile, format: "other" })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.error).toContain("format")
  })

  it("passes through unknown top-level fields", () => {
    const result = validateUnderleafFile({ ...minimalFile, futureField: "hello", anotherFuture: 42 })
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect((result.data as any).futureField).toBe("hello")
      expect((result.data as any).anotherFuture).toBe(42)
    }
  })

  it("passes through unknown metadata fields", () => {
    const result = validateUnderleafFile({
      ...minimalFile,
      metadata: { createdAt: 1000, updatedAt: 1000, futureMeta: true },
    })
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect((result.data.metadata as any).futureMeta).toBe(true)
    }
  })

  it("rejects unsupported version below minimum", () => {
    const result = validateUnderleafFile({ ...minimalFile, version: 0 })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.error).toContain("version")
  })

  it("rejects unsupported version above maximum", () => {
    const result = validateUnderleafFile({ ...minimalFile, version: 99 })
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.error).toContain("version")
  })

  it("migrates v3 files to the current version", () => {
    const result = validateUnderleafFile({ ...minimalFile, version: 3 })
    expect(result.valid).toBe(true)
    if (result.valid) expect(result.data.version).toBe(4)
  })

  it("accepts files already at the current version", () => {
    const result = validateUnderleafFile({ ...minimalFile, version: 4 })
    expect(result.valid).toBe(true)
    if (result.valid) expect(result.data.version).toBe(4)
  })

  it("rejects non-object input", () => {
    expect(validateUnderleafFile("not an object").valid).toBe(false)
    expect(validateUnderleafFile(null).valid).toBe(false)
  })
})

describe("StoredImageBlockSchema", () => {
  it("accepts stored image data without file", () => {
    expect(StoredImageBlockSchema.parse({ caption: "C", width: "50%" })).toBeDefined()
  })

  it("defaults optional fields", () => {
    const r = StoredImageBlockSchema.parse({})
    expect(r.caption).toBe("")
    expect(r.width).toBe("100%")
    expect(r.alignment).toBe("center")
    expect(r.borderRadius).toBe(0)
  })

  it("accepts valid crop rect", () => {
    const r = StoredImageBlockSchema.parse({
      crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
    })
    expect(r.crop).toEqual({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
  })

  it("rejects crop rect with values outside 0-1", () => {
    expect(() =>
      StoredImageBlockSchema.parse({ crop: { x: -0.1, y: 0, width: 1, height: 1 } })
    ).toThrow()
    expect(() =>
      StoredImageBlockSchema.parse({ crop: { x: 0, y: 0, width: 1.1, height: 1 } })
    ).toThrow()
  })

  it("rejects crop rect with zero width or height", () => {
    expect(() =>
      StoredImageBlockSchema.parse({ crop: { x: 0, y: 0, width: 0, height: 0.5 } })
    ).toThrow()
  })
})

describe("CalloutBlockSchema", () => {
  it("accepts valid callout", () => {
    expect(CalloutBlockSchema.parse({ content: "Note text" })).toBeDefined()
  })

  it("accepts all variants", () => {
    for (const v of ["info", "warning", "tip", "danger", "note"]) {
      const r = CalloutBlockSchema.parse({ content: "x", variant: v })
      expect(r.variant).toBe(v)
    }
  })

  it("rejects invalid variant", () => {
    expect(() => CalloutBlockSchema.parse({ content: "x", variant: "unknown" })).toThrow()
  })
})

describe("BlockquoteBlockSchema", () => {
  it("accepts valid blockquote", () => {
    expect(BlockquoteBlockSchema.parse({ quote: "Q", citation: "C" })).toBeDefined()
  })

  it("accepts bordered variant", () => {
    const r = BlockquoteBlockSchema.parse({ quote: "Q", citation: "", variant: "bordered" })
    expect(r.variant).toBe("bordered")
  })

  it("rejects invalid variant", () => {
    expect(() => BlockquoteBlockSchema.parse({ quote: "Q", citation: "", variant: "unknown" })).toThrow()
  })
})

describe("DefinitionBlockSchema", () => {
  it("accepts valid definition", () => {
    expect(DefinitionBlockSchema.parse({ term: "T", definition: "D" })).toBeDefined()
  })

  it("accepts card variant", () => {
    const r = DefinitionBlockSchema.parse({ term: "T", definition: "D", variant: "card" })
    expect(r.variant).toBe("card")
  })

  it("rejects invalid variant", () => {
    expect(() => DefinitionBlockSchema.parse({ term: "T", definition: "D", variant: "bad" })).toThrow()
  })
})

describe("validateBlocks edge cases", () => {
  it("reports multiple block errors at once", () => {
    const blocks = [
      { id: "a", type: "section", data: { heading: 123 } },
      { id: "b", type: "code", data: { language: ["not", "string"] } },
    ] as any
    const result = validateBlocks(blocks)
    expect(result.valid).toBe(false)
    expect(Object.keys(result.errors).length).toBe(2)
  })

  it("ignores disabled blocks", () => {
    const blocks = [
      { id: "1", type: "section", disabled: true, data: { heading: 123 } },
    ] as any
    expect(validateBlocks(blocks)).toEqual({ valid: true, errors: {} })
  })

  it("validates callout blocks correctly", () => {
    const blocks = [{ id: "1", type: "callout", data: { content: "Note" } }] as any
    expect(validateBlocks(blocks)).toEqual({ valid: true, errors: {} })
  })
})

describe("validatePdfOptions edge cases", () => {
  it("accepts all margin values", () => {
    for (const m of ["compact", "normal", "wide"] as const) {
      expect(validatePdfOptions({ margin: m })).toEqual({})
    }
  })

  it("accepts an enabled cover page with no errors", () => {
    expect(validatePdfOptions({
      coverPage: { enabled: true, title: "T", author: "A", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    })).toEqual({})
  })

  it("requires cover title/author when enforceMandatory is on", () => {
    const errs = validatePdfOptions({
      enforceMandatory: true,
      coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    })
    expect(errs["coverPage.title"]).toContain("Title")
    expect(errs["coverPage.author"]).toContain("Author")
  })

  it("skips mandatory checks when the cover page is disabled", () => {
    const errs = validatePdfOptions({
      enforceMandatory: true,
      coverPage: { enabled: false, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
    })
    expect(errs).toEqual({})
  })

  it("rejects more than 20 custom lines on the cover page", () => {
    const lines = Array.from({ length: 21 }, () => ({ label: "L", value: "V" }))
    const errs = validatePdfOptions({
      coverPage: { enabled: true, title: "T", author: "A", subject: "", date: "", college: "", registrationNumber: "", lines },
    })
    expect(errs["coverPage.lines"]).toBeDefined()
  })

  it("rejects invalid margin", () => {
    const errs = validatePdfOptions({ margin: "huge" } as any)
    expect(Object.keys(errs).length).toBeGreaterThan(0)
  })

  it("accepts all paper sizes", () => {
    for (const p of ["a4", "us-letter"] as const) {
      expect(validatePdfOptions({ paperSize: p })).toEqual({})
    }
  })

  it("rejects invalid paper size", () => {
    const errs = validatePdfOptions({ paperSize: "invalid-size" } as any)
    expect(Object.keys(errs).length).toBeGreaterThan(0)
  })

  it("rejects invalid pageNumberStart < 1", () => {
    const errs = validatePdfOptions({ pageNumberStart: 0 } as any)
    expect(Object.keys(errs).length).toBeGreaterThan(0)
  })

  it("rejects invalid pageNumberOffset < 0", () => {
    const errs = validatePdfOptions({ pageNumberOffset: -1 } as any)
    expect(Object.keys(errs).length).toBeGreaterThan(0)
  })
})

describe("validateImageFile edge cases", () => {
  it("throws on null file (guarded by caller)", () => {
    expect(() => (validateImageFile as any)(null)).toThrow()
  })

  it("accepts jpeg", () => {
    const file = new File([""], "test.jpg", { type: "image/jpeg" })
    Object.defineProperty(file, "size", { value: 5000 })
    expect(validateImageFile(file)).toBeNull()
  })

  it("accepts webp", () => {
    const file = new File([""], "test.webp", { type: "image/webp" })
    Object.defineProperty(file, "size", { value: 5000 })
    expect(validateImageFile(file)).toBeNull()
  })

  it("accepts gif", () => {
    const file = new File([""], "test.gif", { type: "image/gif" })
    Object.defineProperty(file, "size", { value: 1000 })
    expect(validateImageFile(file)).toBeNull()
  })

  it("rejects invalid type by extension", () => {
    const file = new File([""], "test.bmp", { type: "image/bmp" })
    Object.defineProperty(file, "size", { value: 1000 })
    const err = validateImageFile(file)
    expect(err).toContain("Unsupported")
  })
})

describe("validateChartData edge cases", () => {
  it("returns error for dataset with empty data array", () => {
    const err = validateChartData(["A"], [{ label: "S", data: [] }])
    expect(err).toContain("must have 1 data points")
  })

  it("returns error when data points count mismatches labels count", () => {
    const err = validateChartData(["A", "B", "C"], [{ label: "S", data: [1, 2] }])
    expect(err).toContain("must have 3 data points")
  })
})

describe("StoredBlockSchema", () => {
  it("accepts stored block with name and disabled", () => {
    const r = StoredBlockSchema.parse({ id: "1", type: "section", data: { heading: "H", content: "C" }, name: "Custom", disabled: true })
    expect(r.name).toBe("Custom")
    expect(r.disabled).toBe(true)
  })

  it("rejects unknown block type", () => {
    expect(() => StoredBlockSchema.parse({ id: "1", type: "unknown", data: {} })).toThrow()
  })
})

describe("passthrough forward compatibility", () => {
  it("CoverPageSchema preserves unknown fields", () => {
    const result = CoverPageSchema.parse({
      enabled: true,
      title: "T", author: "A", subject: "", date: "", college: "", registrationNumber: "", lines: [],
      newField: "future value",
    })
    expect((result as any).newField).toBe("future value")
  })

  it("SectionBlockSchema preserves unknown fields", () => {
    const result = SectionBlockSchema.parse({ heading: "H", content: "C", futureFlag: true })
    expect((result as any).futureFlag).toBe(true)
  })

  it("PdfOptionsSchema preserves unknown fields", () => {
    const result = PdfOptionsSchema.parse({ newOption: "future", pageNumbers: false })
    expect((result as any).newOption).toBe("future")
    expect(result.pageNumbers).toBe(false)
  })

  it("StoredBlockSchema passes through unknown block data fields", () => {
    const result = StoredBlockSchema.parse({
      id: "1",
      type: "section",
      data: { heading: "H", content: "C", futureData: 123 },
    })
    expect((result.data as any).futureData).toBe(123)
  })

  it("DrawingBlockSchema preserves unknown fields", () => {
    const result = DrawingBlockSchema.parse({ strokes: [], futureFlag: true })
    expect((result as any).futureFlag).toBe(true)
  })
})

describe("text-font block registry pin", () => {
  // TEXT_FONT_BLOCK_TYPES (types/block.ts) is the single runtime source of
  // truth for which blocks carry a per-block font. These tests pin the Zod
  // schemas to it: adding fontFamily to one place without the other fails.
  function schemaByType(schema: typeof StoredBlockSchema): Record<string, unknown> {
    const byType: Record<string, unknown> = {}
    for (const option of (schema as any).options as Array<{ shape: any }>) {
      byType[option.shape.type.value as string] = option.shape.data.shape
    }
    return byType
  }

  it.each([StoredBlockSchema, BlockSchema])("declares fontFamily in exactly the text-font data schemas", (schema) => {
    const shapes = schemaByType(schema)
    for (const type of TEXT_FONT_BLOCK_TYPES) {
      expect("fontFamily" in (shapes[type] as object), `${type} must declare fontFamily`).toBe(true)
    }
    for (const type of Object.keys(shapes)) {
      if (TEXT_FONT_BLOCK_TYPES.includes(type as never)) continue
      expect("fontFamily" in (shapes[type] as object), `${type} must not declare fontFamily`).toBe(false)
    }
  })

  it("covers every declared fontFamily schema key with a text-font block type", () => {
    const shapes = schemaByType(StoredBlockSchema)
    const withFont = Object.keys(shapes).filter((t) => "fontFamily" in (shapes[t] as object))
    expect(withFont.sort()).toEqual([...TEXT_FONT_BLOCK_TYPES].sort())
  })
})
