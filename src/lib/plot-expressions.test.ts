import { beforeAll, describe, expect, it } from "vitest"
import { loadDocumentWasm, samplePlotExpressions } from "./markdown-parse"

beforeAll(loadDocumentWasm)

function compileExpression(source: string, x = 0) {
  const [result] = samplePlotExpressions({ expressions: [source], xMin: x, xMax: x })!
  if (!result) return { ok: false as const, error: "Enter a function of x" }
  return "error" in result ? { ok: false as const, error: result.error } : { ok: true as const, y: result.samples[0] }
}

function at(source: string, x: number): number {
  const compiled = compileExpression(source, x)
  if (!compiled.ok) throw new Error(compiled.error)
  return compiled.y
}

describe("compileExpression", () => {
  it("follows the usual precedence", () => {
    expect(at("1 + 2 * 3", 0)).toBe(7)
    expect(at("-x^2", 3)).toBe(-9)
    expect(at("2^3^2", 0)).toBe(512)
    expect(at("2^-1", 0)).toBe(0.5)
    expect(at("x ** 2", 4)).toBe(16)
    expect(at("6 / 2 * 3", 0)).toBe(9)
  })

  it("reads implied multiplication and names without spaces", () => {
    expect(at("2x", 3)).toBe(6)
    expect(at("2x^2", 3)).toBe(18)
    expect(at("(x+1)(x-1)", 3)).toBe(8)
    expect(at("xsin(x)", Math.PI / 2)).toBeCloseTo(Math.PI / 2)
    expect(at("2pi", 0)).toBeCloseTo(2 * Math.PI)
    expect(at("3sin x", Math.PI / 2)).toBeCloseTo(3)
    expect(at("exp(1)", 0)).toBeCloseTo(Math.E)
    expect(at("2e", 0)).toBeCloseTo(2 * Math.E)
    expect(at("1e3", 0)).toBe(1000)
  })

  it("supports functions, absolute bars and a leading y =", () => {
    expect(at("|x| - 1", -3)).toBe(2)
    expect(at("x|x|", -2)).toBe(-4)
    expect(at("y = ln(x)", Math.E)).toBeCloseTo(1)
    expect(at("f(x) = sqrt(x)", 9)).toBe(3)
    expect(at("max(x, 0, 1)", -5)).toBe(1)
    expect(at("mod(x, 3)", -1)).toBe(2)
    expect(at("log(100)", 0)).toBe(2)
    expect(at("atan(1/round(x))", -0.2)).toBeCloseTo(-Math.PI / 2)
  })

  it("explains what it cannot read", () => {
    for (const [source, message] of [["", /Enter a function/], ["foo(x)", /Unknown name/], ["(x", /Missing/], ["x)", /Unmatched/], ["sin()", /Empty parentheses/], ["pow(x)", /2 arguments/], ["x $ 2", /Unexpected/]] as const) {
      const result = compileExpression(source)
      expect(result.ok, source).toBe(false)
      if (!result.ok) expect(result.error).toMatch(message)
    }
  })

  it("never evaluates code and limits size and depth", () => {
    expect(compileExpression("constructor").ok).toBe(false)
    expect(compileExpression("x".repeat(600)).ok).toBe(false)
    expect(compileExpression("(".repeat(200) + "x" + ")".repeat(200)).ok).toBe(false)
  })
})
