import { ExportDomainError, type ExportErrorCode } from "@/contracts/errors"

/** A problem found while preparing or printing a document. */
export interface RenderDiagnostic {
  /** Stable code for validation diagnostics (for example `reference-unresolved`). */
  code?: string
  severity: "error" | "warning" | "info"
  message: string
  /** Pipeline stage that produced this diagnostic. */
  phase?: "validation" | "assets" | "layout"
  /** Canonical top-level Plate id when the problem can be focused in-editor. */
  blockId?: string
}

export type CompileErrorKind = "render" | "validation" | "timeout" | "internal"

export class CompileError extends ExportDomainError {
  public readonly kind: CompileErrorKind
  public readonly diagnostics: RenderDiagnostic[]
  public readonly details?: string

  constructor(message: string, opts?: { details?: string; diagnostics?: RenderDiagnostic[]; kind?: CompileErrorKind }) {
    const kind = opts?.kind ?? "internal"
    const code: ExportErrorCode = kind === "validation" ? "EXPORT_INVALID_DOCUMENT" : kind === "timeout" ? "EXPORT_TIMEOUT" : "EXPORT_FAILED"
    super(code, message, { retryable: kind === "timeout" })
    this.name = "CompileError"
    this.kind = kind
    this.details = opts?.details
    this.diagnostics = opts?.diagnostics ?? []
  }
}
