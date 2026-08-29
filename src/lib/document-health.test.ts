import { describe, expect, it } from "vitest"
import { buildDocumentHealth } from "@/lib/document-health"
import { defaultPdfOptions } from "@/lib/pdf-options"
import type { Block } from "@/types/block"

function block(id: string, type: Block["type"], data: Record<string, unknown>, extra: Partial<Block> = {}): Block {
  return { id, type, data, ...extra } as Block
}

function health(overrides: Partial<Parameters<typeof buildDocumentHealth>[0]> = {}) {
  return buildDocumentHealth({
    title: "Document",
    blocks: [],
    pdfOptions: defaultPdfOptions,
    saveStatus: "saved",
    uploads: {},
    compileError: null,
    culprits: null,
    diagnostics: [],
    plan: "free",
    online: true,
    ...overrides,
  })
}

describe("buildDocumentHealth", () => {
  it("returns a clean snapshot for a valid empty document", () => {
    expect(health()).toMatchObject({ errorCount: 0, warningCount: 0, progressCount: 0, issues: [] })
  })

  it("reports title, mandatory cover fields, and invalid PDF settings", () => {
    const result = health({
      title: "  ",
      pdfOptions: {
        ...defaultPdfOptions,
        enforceMandatory: true,
        fontSize: -1,
        coverPage: { enabled: true, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] },
      },
    })

    expect(result.issues.map((issue) => issue.id)).toEqual(expect.arrayContaining([
      "document:title",
      "pdf:coverPage.title",
      "pdf:fontSize",
    ]))
  })

  it("detects empty and dangling references while accepting emitted labels", () => {
    const blocks = [
      block("section", "section", { heading: "Intro", content: "Body", level: 1, label: "sec:intro" }),
      block("valid", "ref", { target: " sec:intro " }),
      block("empty", "ref", { target: "" }),
      block("missing", "ref", { target: "sec:gone" }),
    ]
    const result = health({ blocks, pdfOptions: { ...defaultPdfOptions, headingNumbering: "1.1" } })

    expect(result.issues.find((issue) => issue.id === "block:valid:dangling-reference")).toBeUndefined()
    expect(result.issues.find((issue) => issue.id === "block:empty:empty-reference")?.severity).toBe("warning")
    expect(result.issues.find((issue) => issue.id === "block:missing:dangling-reference")?.severity).toBe("error")
  })

  it("ignores disabled blocks and stale upload records", () => {
    const result = health({
      blocks: [block("disabled", "image", { preview: "" }, { disabled: true })],
      uploads: {
        deleted: { blockId: "deleted", type: "draft-image", progress: 5, status: "error", error: "boom" },
      },
    })

    expect(result.issues).toEqual([])
    expect(result.blockUsage.used).toBe(1)
  })

  it("reports upload progress and clamps malformed percentages", () => {
    const result = health({
      blocks: [block("image", "image", { preview: "blob:test" })],
      uploads: {
        image: { blockId: "image", type: "draft-image", progress: 999, status: "uploading" },
      },
    })

    expect(result.progressCount).toBe(1)
    expect(result.issues[0].detail).toBe("100% complete.")
  })

  it("prefers attributed compile culprits over a duplicate global compile issue", () => {
    const result = health({
      blocks: [block("math", "math", { equation: "x", isBlock: true, caption: "" }, { name: "Equation" })],
      compileError: "Compile failed",
      culprits: [{ blockId: "math", blockType: "math", blockName: "Equation", error: "Bad equation" }],
      contentRevision: 2,
      lastCompileRevision: 2,
    })

    expect(result.issues.filter((issue) => issue.id.startsWith("compile:"))).toEqual([
      expect.objectContaining({ id: "compile:math", blockId: "math" }),
    ])
  })

  it("keeps both the offline warning and a known save failure", () => {
    const offline = health({ online: false, saveStatus: "error" })
    expect(offline.issues.filter((issue) => issue.id.startsWith("sync:")).map((issue) => issue.id)).toEqual([
      "sync:error",
      "sync:offline",
    ])

    const failed = health({ online: true, saveStatus: "error" })
    expect(failed.issues[0]).toMatchObject({ id: "sync:error", action: "retry-save" })
  })

  it("marks dirty, compiling, and uploading documents as in progress", () => {
    const dirty = health({ dirty: true })
    expect(dirty.issues).toContainEqual(expect.objectContaining({ id: "sync:pending", severity: "progress" }))

    const compiling = health({ compileInProgress: true })
    expect(compiling.issues).toContainEqual(expect.objectContaining({ id: "compile:progress", severity: "progress" }))
  })

  it("drops compile failures after the compiled content revision becomes stale", () => {
    const current = health({ compileError: "Bad source", contentRevision: 4, lastCompileRevision: 4 })
    expect(current.issues).toContainEqual(expect.objectContaining({ id: "compile:document" }))

    const stale = health({ compileError: "Bad source", contentRevision: 5, lastCompileRevision: 4 })
    expect(stale.issues.find((issue) => issue.id.startsWith("compile:"))).toBeUndefined()
  })

  it("does not treat a preview-only image as compiler-ready", () => {
    const previewOnly = health({ blocks: [block("image", "image", { file: null, preview: "blob:test", imageUrl: "" })] })
    expect(previewOnly.issues).toContainEqual(expect.objectContaining({ id: "block:image:empty-image" }))

    const localFile = new File(["x"], "figure.png", { type: "image/png" })
    const local = health({ blocks: [block("image", "image", { file: localFile, preview: "blob:test", imageUrl: "" })] })
    expect(local.issues).toContainEqual(expect.objectContaining({ id: "block:image:local-image", severity: "error" }))
  })

  it("reports reached and exceeded plan limits using active blocks only", () => {
    const fiftyBlocks = Array.from({ length: 50 }, (_, index) => block(`s${index}`, "section", { heading: "", content: "", level: 1 }))
    const reached = health({ blocks: fiftyBlocks, plan: "free" })
    expect(reached.issues).toContainEqual(expect.objectContaining({ id: "limit:block:reached", severity: "warning" }))

    const exceeded = health({ blocks: [...fiftyBlocks, block("extra", "section", { heading: "", content: "", level: 1 })], plan: "free" })
    expect(exceeded.issues).toContainEqual(expect.objectContaining({ id: "limit:block:exceeded", severity: "error" }))
  })

  it("counts disabled blocks because editor enforcement counts them", () => {
    const blocks = Array.from({ length: 50 }, (_, index) => block(`s${index}`, "section", { heading: "", content: "", level: 1 }, { disabled: index === 0 }))
    const result = health({ blocks, plan: "free" })
    expect(result.blockUsage.used).toBe(50)
    expect(result.issues).toContainEqual(expect.objectContaining({ id: "limit:block:reached" }))
  })
})
