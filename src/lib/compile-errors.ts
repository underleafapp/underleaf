import type { SourceMapEntry } from "@/editor/export/typst/types"
import { ExportDomainError, type ExportErrorCode } from "@/contracts/errors"

export interface TypstDiagnostic {
  /** Stable code for validation diagnostics (for example `reference-unresolved`). */
  code?: string
  severity: "error" | "warning" | "info"
  message: string
  /** Pipeline stage that produced this diagnostic. */
  phase?: "validation" | "assets" | "serialization" | "compile" | "layout"
  /** Canonical top-level Plate id when the problem can be focused in-editor. */
  blockId?: string
  range?: string
  package?: string
}

export type CompileErrorKind = "typst" | "validation" | "timeout" | "no-output" | "internal" | "engine"

export class CompileError extends ExportDomainError {
  public readonly kind: CompileErrorKind
  public readonly diagnostics: TypstDiagnostic[]
  public readonly elapsedMs: number
  public readonly sourceMap?: SourceMapEntry[]
  public readonly details?: string
  public readonly initWaitMs?: number
  public readonly engineWasReady?: boolean

  constructor(
    message: string,
    opts?: {
      details?: string
      diagnostics?: TypstDiagnostic[]
      elapsedMs?: number
      sourceMap?: SourceMapEntry[]
      kind?: CompileErrorKind
      initWaitMs?: number
      engineWasReady?: boolean
    },
  ) {
    const kind = opts?.kind ?? "internal"
    const code: ExportErrorCode = kind === "validation"
      ? "EXPORT_INVALID_DOCUMENT"
      : kind === "timeout"
        ? "EXPORT_TIMEOUT"
        : kind === "engine"
          ? "EXPORT_ENGINE_UNAVAILABLE"
          : "EXPORT_FAILED"
    super(code, message, { retryable: kind === "timeout" || kind === "engine" })
    this.name = "CompileError"
    this.kind = kind
    this.details = opts?.details
    this.diagnostics = opts?.diagnostics ?? []
    this.elapsedMs = opts?.elapsedMs ?? 0
    this.sourceMap = opts?.sourceMap
    this.initWaitMs = opts?.initWaitMs
    this.engineWasReady = opts?.engineWasReady
  }
}

/** One line per Typst error: `[package] message (range)`. */
export function describeTypstErrors(errors: readonly TypstDiagnostic[]): string {
  return errors.map((d) => {
    const loc = d.range ? ` (${d.range})` : ""
    const pkg = d.package && d.package !== "none" ? `[${d.package}] ` : ""
    return `${pkg}${d.message}${loc}`
  }).join("\n")
}
