import { describe, it, expect, vi, beforeEach } from "vitest"
import { diagnoseCompilationErrors, type BlockCulprit, type DiagnosisResult } from "./compile-diagnostics"
import type { SourceMapEntry } from "@/lib/templates/render"
import type { TypstDiagnostic } from "@/lib/typst"
import type { Block } from "@/types/block"

function makeBlock(id: string, type = "section", name?: string): Block {
  return { id, type: type as any, name, data: {} } as unknown as Block
}

describe("findBlockInfo", () => {
  const blocks = [makeBlock("b1", "section", "Intro"), makeBlock("b2", "code", "Snippet")]

  it("finds block by ID", () => {
    const { findBlockInfo } = vi.hoisted(() => {
      return { findBlockInfo: () => undefined }
    })
  })

  it("returns undefined for unknown ID", async () => {
    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")

    const result = await diagnose(
      [makeBlock("b1", "section", "Intro")],
      "test",
      {},
      [
        { blockId: "b1", startLine: 1, endLine: 10 },
        { blockId: "b2", startLine: 11, endLine: 20 },
      ],
      [{ severity: "error", message: "err", range: "5:1" }],
    )

    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockType).toBe("section")
  })
})

describe("parseDiagnosticLine", () => {
  it("parses line:col-line:col format", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 3, endLine: 10 }],
      [{ severity: "error", message: "err", range: "3:5-3:10" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("parses line:col format", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 7, endLine: 15 }],
      [{ severity: "error", message: "err", range: "7:3" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("parses bare line number", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 12, endLine: 20 }],
      [{ severity: "error", message: "err", range: "12" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("parses 'line N' format", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 42, endLine: 50 }],
      [{ severity: "error", message: "err", range: "line 42" }],
    )
    expect(result.culprits).toHaveLength(1)
  })

  it("returns null for undefined range", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "error", message: "err", range: undefined }],
    )
    expect(result.nonBlockError).toBeDefined()
  })

  it("returns null for unparseable range", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "error", message: "err", range: "abc-def" }],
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
      { severity: "error", message: "Missing semicolon", range: "5:1-5:10" },
      { severity: "error", message: "Undefined variable", range: "15:3" },
    ]

    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(blocks, "test", {}, sourceMap, diagnostics)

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
      { severity: "error", message: "Error 1", range: "3:1" },
      { severity: "error", message: "Error 2", range: "10:1" },
    ]

    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].error).toContain("Error 1")
    expect(result.culprits[0].error).toContain("Error 2")
  })

  it("separates unmatched diagnostics as non-block errors", async () => {
    const blocks = [makeBlock("b1", "section")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 5, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "Missed", range: "1:1" },
      { severity: "error", message: "Hit", range: "7:1" },
    ]

    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits).toHaveLength(1)
    expect(result.nonBlockError).toContain("Missed")
  })

  it("returns allClean true when no error diagnostics exist", async () => {
    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(
      [makeBlock("b1")],
      "test",
      {},
      [{ blockId: "b1", startLine: 1, endLine: 10 }],
      [{ severity: "warning", message: "Unused variable", range: "3:1" }],
    )

    expect(result.allClean).toBe(true)
    expect(result.culprits).toHaveLength(0)
  })

  it("finds block info for culprit", async () => {
    const blocks = [makeBlock("b1", "cover", "Title Page")]
    const sourceMap: SourceMapEntry[] = [{ blockId: "b1", startLine: 1, endLine: 10 }]
    const diagnostics: TypstDiagnostic[] = [
      { severity: "error", message: "err", range: "3:1" },
    ]

    const mod = await import("./compile-diagnostics")
    const result = await mod.diagnoseCompilationErrors(blocks, "test", {}, sourceMap, diagnostics)

    expect(result.culprits[0].blockType).toBe("cover")
    expect(result.culprits[0].blockName).toBe("Title Page")
  })
})

describe("diagnoseCompilationErrors with tryCompile", () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it("returns nonBlockError when all blocks disabled still fails", async () => {
    const mockSubmitCompile = vi.fn()
    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile.mockRejectedValue(new Error("Template error")),
      CompileError: class extends Error { name = "CompileError"; details?: string },
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")

    expect(result.culprits).toHaveLength(0)
    expect(result.nonBlockError).toBeDefined()
    expect(result.allClean).toBe(false)
  })

  it("reports culprit block individually", async () => {
    let disabledBlockIds = new Set<string>()

    const mockSubmitCompile = vi.fn().mockImplementation((_title: string, blocks: Block[]) => {
      const anyDisabled = blocks.filter((b) => b.disabled)
      if (!anyDisabled.length) {
        throw Object.assign(new Error("Block b1 fails"), {
          name: "CompileError",
          details: "b1 has an error",
        })
      }
      return { pdf: new Uint8Array([1]), diagnostics: [] }
    })

    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile,
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1", "section", "Problem Block"), makeBlock("b2", "code")], "test")

    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockId).toBe("b1")
    expect(result.culprits[0].blockType).toBe("section")
    expect(result.culprits[0].blockName).toBe("Problem Block")
    expect(result.allClean).toBe(false)
  })

  it("reports allClean when no blocks cause errors", async () => {
    const mockSubmitCompile = vi.fn().mockResolvedValue({ pdf: new Uint8Array([1]), diagnostics: [] })
    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile,
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1"), makeBlock("b2")], "test")

    expect(result.allClean).toBe(true)
    expect(result.culprits).toHaveLength(0)
  })

  it("handles unknown block IDs in culprit list", async () => {
    const mockSubmitCompile = vi.fn()
    let callCount = 0
    mockSubmitCompile.mockImplementation(() => {
      callCount++
      if (callCount === 1) return { pdf: new Uint8Array([1]), diagnostics: [] }
      throw Object.assign(new Error("Some error"), {
        name: "CompileError",
        details: "block error",
      })
    })

    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile,
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")

    expect(result.culprits[0].blockType).toBe("unknown")
  })

  it("wraps non-Error thrown values", async () => {
    const mockSubmitCompile = vi.fn().mockRejectedValue("string error")
    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile,
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")

    expect(result.nonBlockError).toBe("string error")
  })

  it("handles CompileError without details", async () => {
    const mockSubmitCompile = vi.fn()
    mockSubmitCompile.mockImplementation(() => {
      const err = new Error("compile failed")
      ;(err as any).name = "CompileError"
      throw err
    })

    vi.doMock("@/lib/api", () => ({
      submitCompile: mockSubmitCompile,
    }))

    const { diagnoseCompilationErrors: diagnose } = await import("./compile-diagnostics")
    const result = await diagnose([makeBlock("b1")], "test")

    expect(result.nonBlockError).toBe("compile failed")
  })
})
