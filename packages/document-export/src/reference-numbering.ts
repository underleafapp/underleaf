import { computeReferenceNumbering, type ReferenceNumbering } from "@underleaf/document-core/numbering"
import type { CitationFormatter } from "@underleaf/document-core/citation-format"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { equationConversionProblem } from "./math-check"

/** Parsing math is the dominant cost of numbering, and equations rarely change. */
const convertible = new Map<string, boolean>()
const MAX_CACHED = 5000

function isEquationConvertible(tex: string, display: boolean): boolean {
  const key = `${display ? "d" : "i"}${tex}`
  let result = convertible.get(key)
  if (result === undefined) {
    if (convertible.size >= MAX_CACHED) convertible.clear()
    result = equationConversionProblem(tex, display) === undefined
    convertible.set(key, result)
  }
  return result
}

/**
 * Reference and citation labels for a document, by the renderer's rules and
 * its equation fallback check, so the editor and the PDF agree.
 */
export function referenceNumbering(content: unknown, publishing?: Pick<PublishingSettings, "headingNumbering" | "equationNumbering">, formatCitations?: CitationFormatter): ReferenceNumbering {
  return computeReferenceNumbering(content, {
    headingNumbering: publishing?.headingNumbering,
    equationNumbering: publishing?.equationNumbering,
    isEquationConvertible,
    formatCitations,
  })
}
