/**
 * Plan-dependent editor caps, single source of truth for every surface that
 * enforces or advertises them (block picker, import review dialog, agent
 * append path). Keep the values here in sync with the PRD §5.
 */

export type Plan = "anonymous" | "free" | "pro" | "premium"

export function normalizePlan(plan: string | undefined): Plan {
  const normalized = plan?.trim().toLowerCase()
  if (normalized === "premium" || normalized === "free" || normalized === "pro") return normalized
  return "anonymous"
}

/** Max blocks per document. */
export function getBlockLimit(plan: string | undefined): number {
  return normalizePlan(plan) === "premium" ? 500 : 50
}

/** Max image blocks per document; Infinity = unlimited. */
export function getImageLimit(plan: string | undefined): number {
  switch (normalizePlan(plan)) {
    case "premium": return Number.POSITIVE_INFINITY
    case "free": return 30
    default: return 10
  }
}

export interface PdfImportLimits {
  blockLimit: number
  imageLimit: number
}

/**
 * Limits for the PDF import review dialog. The import creates/appends the
 * same blocks the editor caps elsewhere, so the dialog mirrors those caps
 * exactly; premium returns undefined (unlimited).
 */
export function getPdfImportLimits(plan: string | undefined): PdfImportLimits | undefined {
  if (normalizePlan(plan) === "premium") return undefined
  return { blockLimit: getBlockLimit(plan), imageLimit: getImageLimit(plan) }
}
