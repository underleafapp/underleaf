import { describe, expect, it } from "vitest"
import { tex2typst } from "tex2typst"
import { convertLatexToTypstMath } from "./markdown"

const options = {
  nonStrict: true,
  preferShorthands: false,
  fracToSlash: false,
  optimize: false,
} as const

describe("convertLatexToTypstMath", () => {
  it("uses tex2typst as the canonical converter", () => {
    const formulas = [
      "\\alpha + \\frac{x^2}{2}",
      "\\overline{x} + \\mathscr{L}",
      "\\begin{matrix} a & b \\\\\\ c & d \\end{matrix}",
    ]

    for (const formula of formulas) {
      expect(convertLatexToTypstMath(formula)).toBe(tex2typst(formula, options).trim())
    }
  })

  it("trims converted math and sanitizes empty input", () => {
    expect(convertLatexToTypstMath("  \\alpha  ")).toBe("alpha")
    expect(convertLatexToTypstMath("\u0000\\alpha\uFFFD")).toBe("alpha")
    expect(convertLatexToTypstMath("")).toBe("")
    expect(convertLatexToTypstMath(" \n\t ")).toBe("")
  })

  it("supports unknown commands without preserving raw TeX escapes", () => {
    expect(convertLatexToTypstMath("\\unknown x")).toBe("unknown x")
    expect(convertLatexToTypstMath("\\unknown x")).not.toContain("\\unknown")
  })

  it("returns an empty expression for malformed TeX instead of throwing", () => {
    const malformed = ["\\sqrt", "x^", "\\frac{a", "\\begin{matrix} a"]

    for (const formula of malformed) {
      expect(() => convertLatexToTypstMath(formula)).not.toThrow()
      expect(convertLatexToTypstMath(formula)).toBe("")
    }
  })
})
