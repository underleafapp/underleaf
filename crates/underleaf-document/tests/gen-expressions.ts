// bun crates/underleaf-document/tests/gen-expressions.ts
import { writeFileSync } from "node:fs"
import { compileExpression } from "../../../packages/document-core/src/function-expression"
const sources = ["sin(x)", "x^2 - 3x + 2", "2e^(-x/4)cos(3x)", "|x|", "y = ln(x)", "f(x) = x**2", "xsin(x)", "(x+1)(x-1)", "sin x", "sin 2x", "2^3^2", "-x^2", "pow(2, x)", "pow x", "mod(x, 3)", "max(x, 1, 2)", "min()", "abs(x, 2)", "", "   ", "foo(x)", "x +", "(x", "x)", "()", "x $ 2", "3·x", "x÷2", "x−1", "πx", "tau", "2e", "1e3x", ".5x", "5.x", "log(100)", "sqrt(x)", "round(x)", "sign(x)", "tan(x)/x", "|x|x|x||", "1/x", "e^x", "exp(x)", "((((x))))", "x^", "^x", "a", "ln", "sin", "x y", "2 x", "x(2)", "G(x)=x", "Y = x", "y=", "x".repeat(501), "-".repeat(70) + "x", "(".repeat(70) + "x" + ")".repeat(70), "|x", "x|"]
const xs = [-2, -0.5, 0, 0.5, 1, 2, 3.7]
const out = sources.map((source) => {
  const r = compileExpression(source)
  return r.ok ? { source, ok: true, values: xs.map((x) => { const v = r.evaluate(x); return Number.isNaN(v) ? "NaN" : v === Infinity ? "Inf" : v === -Infinity ? "-Inf" : v }) } : { source, ok: false, error: r.error }
})
writeFileSync(new URL("expressions.json", import.meta.url), `${JSON.stringify({ xs, cases: out }, null, 1)}\n`)
console.log(out.length)
