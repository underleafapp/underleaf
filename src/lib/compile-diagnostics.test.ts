import { describe, it, expect, vi, beforeEach } from "vitest"
import type { SourceMapEntry } from "@/lib/templates/render"
import type { TypstDiagnostic } from "@/lib/typst"
import type { Block } from "@/types/block"

function makeBlock(id: string, type = "section", name?: string): Block {
  return { id, type: type as any, name, data: {} } as unknown as Block
}

describe("parseDiagnosticLine via sourceMap matching", () => {
  const blocks = [makeBlock("b1", "section", "Block 1")]

  it("matches line:col-line:col format", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 3, endLine: 10 }],
      [{ severity: "error", message: "err", range: "2:5-2:10" }],
    )
    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockId).toBe("b1")
  })

  it("matches line:col format", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 7, endLine: 15 }],
      [{ severity: "error", message: "err", range: "6:3" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("matches bare line number", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 12, endLine: 20 }],
      [{ severity: "error", message: "err", range: "11" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("matches 'line N' format", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 42, endLine: 50 }],
      [{ severity: "error", message: "err", range: "line 42" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("puts unmatchable range in nonBlockError", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "error", message: "err", range: "abc-def" }],
    )
    expect(result.nonBlockError).toBeDefined()
    expect(result.culprits).toHaveLength(0)
  })

  it("puts undefined range in nonBlockError", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      blocks, "test", {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "error", message: "err", range: undefined }],
    )
    expect(result.nonBlockError).toBeDefined()
  })
})

describe("findCulpritBlocks with sourceMap", () => {
  it("maps diagnostics to correct blocks", async () => {
    const blocks = [makeBlock("b1", "section", "Intro"), makeBlock("b2", "code", "Snippet")]
    const sourceMap: SourceMapEntry[] = [
      { blockId: "b1", startLine: 1, endLine: 10 },
      { blockId: "b2", startLine: 11, endLine: 20 },
    ]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "Missing semicolon", range: "4:1-4:10" },
      { severity: "error", message: "Undefined variable", range: "14:3" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits).toHaveLength(2)
    expect(result.culprits[0].blockId).toBe("b1")
    expect(result.culprits[0].error).toContain("Missing semicolon")
    expect(result.culprits[1].blockId).toBe("b2")
    expect(result.culprits[1].error).toContain("Undefined variable")
  })

  it("groups multiple errors into same culprit", async () => {
    const blocks = [makeBlock("b1", "section")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 1, endLine: 20 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "Error 1", range: "2:1" },
      { severity: "error", message: "Error 2", range: "9:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].error).toContain("Error 1")
    expect(result.culprits[0].error).toContain("Error 2")
  })

  it("separates unmatched diagnostics as non-block errors", async () => {
    const blocks = [makeBlock("b1", "section")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 5, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "Missed", range: "0:1" },
      { severity: "error", message: "Hit", range: "6:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits).toHaveLength(1)
    expect(result.nonBlockError).toContain("Missed")
  })

  it("returns allClean true when no error diagnostics exist", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      [makeBlock("b1")], "test", {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "warning", message: "Unused variable", range: "2:1" }],
    )

    expect(result.allClean).toBe(true)
    expect(result.culprits).toHaveLength(0)
  })

  it("finds block info for culprit", async () => {
    const blocks = [makeBlock("b1", "cover", "Title Page")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 1, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "err", range: "2:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits[0].blockType).toBe("cover")
    expect(result.culprits[0].blockName).toBe("Title Page")
  })

  it("labels unknown block IDs when block not in list", async () => {
    const sourceMap: SourceMapEntry[] = [
      { blockId: "missing-block", startLine: 1, endLine: 10 },
    ]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "err", range: "4:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(
      [makeBlock("b1")], "test", {},
      sourceMap, diagnostics,
    )

    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockId).toBe("missing-block")
    expect(result.culprits[0].blockType).toBe("unknown")
  })

  it("translates dangling label errors into an actionable message", async () => {
    const blocks = [makeBlock("b1", "ref", "Ref block")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 1, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "label `<fig:x>` does not exist in the document", range: "2:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits[0].error).toContain("references label `fig:x`")
    expect(result.culprits[0].error).toContain("deleted, renamed, or disabled")
  })

  it("passes through unrecognized diagnostics untouched", async () => {
    const blocks = [makeBlock("b1", "section")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 1, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "some other error", range: "2:1" },
    ]

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits[0].error).toBe("some other error")
  })
})

describe("diagnoseCompilationErrors with tryCompile", () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it("returns nonBlockError when all blocks disabled still fails", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockRejectedValue(new Error("Template error")),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")
    expect(result.culprits).toHaveLength(0)
    expect(result.nonBlockError).toBeDefined()
    expect(result.allClean).toBe(false)
  })

  it("finds culprit block via binary search", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockImplementation((_title: string, blocks: Block[]) => {
        const disabled = blocks.filter(b => b.disabled).map(b => b.id)
        const enabled = blocks.filter(b => !b.disabled).map(b => b.id)
        // b2 is the culprit: succeeds only when b2 is disabled
        if (disabled.includes("b2")) return { pdf: new Uint8Array([1]), diagnostics: [] }
        throw Object.assign(new Error("compilation error"), {
          name: "CompileError",
          details: `${enabled.join(",")} causes failure`,
        })
      }),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([
      makeBlock("ok1"), makeBlock("b2", "code", "Bad Block"),
    ], "test")
    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockId).toBe("b2")
    expect(result.culprits[0].blockType).toBe("code")
    expect(result.culprits[0].blockName).toBe("Bad Block")
    expect(result.allClean).toBe(false)
  })

  it("reports allClean when no blocks cause errors", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockResolvedValue({ pdf: new Uint8Array([1]), diagnostics: [] }),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1"), makeBlock("b2")], "test")
    expect(result.allClean).toBe(true)
    expect(result.culprits).toHaveLength(0)
  })

  it("wraps non-Error thrown values as Unknown compilation error", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockRejectedValue("string error"),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")
    expect(result.nonBlockError).toBe("Unknown compilation error")
  })

  it("extracts CompileError details", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockImplementation(() => {
        const err = new Error("compile failed")
        ;(err as any).name = "CompileError"
        ;(err as any).details = "specific detail"
        throw err
      }),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")
    expect(result.nonBlockError).toBe("specific detail")
  })

  it("uses err.message when CompileError has no details", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockImplementation(() => {
        const err = new Error("bare compile error")
        ;(err as any).name = "CompileError"
        throw err
      }),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")
    expect(result.nonBlockError).toBe("bare compile error")
  })

  it("handles error on first compile call", async () => {
    vi.doMock("@/lib/api", () => ({
      submitCompile: vi.fn().mockRejectedValue(new Error("first call fails")),
    }))
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")
    expect(result.nonBlockError).toBe("first call fails")
    expect(result.culprits).toHaveLength(0)
  })
})
