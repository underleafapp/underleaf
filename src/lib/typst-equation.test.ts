import { describe, it, expect } from "vitest"
import {
  compileEquationPreview,
  mockCompiler,
  SUCCESS_RESULT,
  installTypstTestLifecycle,
} from "./typst-test-harness"

installTypstTestLifecycle()

describe("compileEquationPreview", () => {
  it("compiles a block equation with display math delimiters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    const result = await compileEquationPreview("x^2 + y^2 = 1", true)

    expect(result).toEqual(new Uint8Array([1, 2, 3]))
    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("$ x^2 + y^2 = 1 $"),
    )
  })

  it("compiles an inline equation with inline math delimiters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    await compileEquationPreview("E = mc^2", false)

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("$E = mc^2$"),
    )
  })

  it("sets page dimensions for equation preview", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)

    await compileEquationPreview("a + b", true)

    expect(mockCompiler.addSource).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("#set page(width: 400pt, height: 120pt, margin: 12pt)"),
    )
  })

  it("throws on empty equation", async () => {
    await expect(compileEquationPreview("", true)).rejects.toThrow("Empty equation")
  })

  it("throws on whitespace-only equation", async () => {
    await expect(compileEquationPreview("   ", true)).rejects.toThrow("Empty equation")
  })
})

describe("compileEquationPreview edge cases", () => {
  it("handles equation with special characters", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const result = await compileEquationPreview("\\alpha + \\beta^2", true)
    expect(result).toBeInstanceOf(Uint8Array)
  })

  it("handles very long equation", async () => {
    mockCompiler.compile.mockResolvedValueOnce(SUCCESS_RESULT)
    const longEq = "x + ".repeat(100) + "y"
    const result = await compileEquationPreview(longEq, true)
    expect(result).toBeInstanceOf(Uint8Array)
  })
})
