import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"
import type { Diagnostic } from "@underleaf/contracts/agent/results"
import { validationIssues } from "./typst/validation"

/** Upper bound on diagnostics a check returns. */
export const MAX_CHECK_DIAGNOSTICS = 500

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function schemaDiagnostics(content: unknown): Diagnostic[] {
  const parsed = CONTENT_SCHEMA.safeParse(content)
  if (parsed.success) return []
  const seen = new Set<string>()
  const diagnostics: Diagnostic[] = []
  for (const issue of parsed.error.issues) {
    const top = typeof issue.path[0] === "number" && Array.isArray(content) ? content[issue.path[0]] : undefined
    const blockId = isRecord(top) && typeof top.id === "string" ? top.id : undefined
    const message = (issue.message || "The content does not match the document schema.").slice(0, 1500)
    const where = issue.path.length > 0 ? ` (at ${issue.path.join(".")})` : ""
    const key = `${blockId ?? ""}\u0000${message}${where}`
    if (seen.has(key)) continue
    seen.add(key)
    diagnostics.push({ code: "schema-invalid", severity: "error", message: `${message}${where}`.slice(0, 2000), ...(blockId ? { path: [blockId] } : {}) })
  }
  return diagnostics
}

/**
 * One fast, deterministic, compile-free check of a document, in a fixed order:
 * schema problems, broken refs and citations, equations that fall back to raw
 * text, then blocks the academic profile says to avoid. Every diagnostic is
 * scoped to its top-level block ID. `publishing` is accepted so callers pass
 * what they hold and future checks can depend on it; none does today.
 */
export function checkDocument(content: unknown, publishing?: unknown): Diagnostic[] {
  void publishing
  const diagnostics = schemaDiagnostics(content)
  for (const issue of validationIssues(content)) {
    diagnostics.push({
      code: issue.code,
      severity: issue.severity,
      message: issue.message,
      ...(issue.blockId ? { path: [issue.blockId] } : {}),
    })
  }
  return diagnostics.slice(0, MAX_CHECK_DIAGNOSTICS)
}
