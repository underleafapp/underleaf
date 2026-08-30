import { tex2typst } from "tex2typst"
import { sanitizeTypstText } from "./escape-typst"

// Keep the output stable for document serialization while letting tex2typst
// handle the complete TeX grammar. In particular, disabling slash fractions
// preserves the function-call form expected by Typst's math syntax.
const TEX2TYPST_OPTIONS = {
  nonStrict: true,
  preferShorthands: false,
  fracToSlash: false,
  optimize: false,
} as const

/**
 * Convert a LaTeX math expression to Typst math.
 *
 * Conversion is deliberately total: malformed or unsupported TeX must not
 * break document import or export. tex2typst's non-strict mode handles
 * unknown commands; parser failures return an empty expression, which the
 * callers treat as an unsupported math node.
 */
export function convertLatexToTypstMath(formula: string): string {
  const source = sanitizeTypstText(formula)
  if (!source.trim()) return ""

  try {
    return tex2typst(source, TEX2TYPST_OPTIONS).trim()
  } catch {
    return ""
  }
}
