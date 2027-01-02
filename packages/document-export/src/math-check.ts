import katex from "katex"
import { splitEquationTag } from "@underleaf/document-core/equation-tag"
import { KATEX_MACROS } from "./print/math-source"

/**
 * Why a LaTeX expression won't typeset, or undefined when KaTeX accepts it.
 * The print engine renders math with KaTeX, so a passing check means the PDF
 * shows typeset math rather than the raw source.
 */
export function latexMathError(tex: string, display: boolean): string | undefined {
  try {
    katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: "ignore", trust: false, output: "mathml", macros: { ...KATEX_MACROS } })
    return undefined
  } catch (error) {
    if (error instanceof katex.ParseError) return error.rawMessage || error.message
    return error instanceof Error ? error.message : String(error)
  }
}

/**
 * The message render and check share for LaTeX that falls back to raw text,
 * or undefined when the expression typesets. Display equations strip `\tag`
 * first, as the renderer numbers them itself.
 */
export function equationConversionProblem(tex: string, display: boolean): string | undefined {
  if (!tex.trim()) return undefined
  const source = display ? splitEquationTag(tex).source : tex
  const error = latexMathError(source, display)
  if (error === undefined) return undefined
  // Name the expression itself: agents find it by its text, not by a generated block ID.
  const shown = source.split(/\s+/).filter(Boolean).join(" ")
  const clipped = [...shown].length > 60 ? `${[...shown].slice(0, 60).join("")}…` : shown
  const label = display ? `Equation $$${clipped}$$` : `Inline equation $${clipped}$`
  return `${label}: the LaTeX could not be typeset, so the PDF shows the raw source: ${error}. Rewrite the expression with supported commands.`
}
