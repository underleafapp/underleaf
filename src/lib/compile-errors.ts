import type { SourceMapEntry } from "@/editor/export/typst/types"

export interface TypstDiagnostic {
  severity: "error" | "warning" | "info"
  message: string
  /** Pipeline stage that produced this diagnostic. */
  phase?: "validation" | "assets" | "serialization" | "compile"
  /** Canonical top-level Plate id when the problem can be focused in-editor. */
  blockId?: string
  range?: string
  package?: string
}

export type CompileErrorKind = "typst" | "validation" | "timeout" | "no-output" | "internal" | "engine"

export class CompileError extends Error {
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
    super(message)
    this.name = "CompileError"
    this.kind = opts?.kind ?? "internal"
    this.details = opts?.details
    this.diagnostics = opts?.diagnostics ?? []
    this.elapsedMs = opts?.elapsedMs ?? 0
    this.sourceMap = opts?.sourceMap
    this.initWaitMs = opts?.initWaitMs
    this.engineWasReady = opts?.engineWasReady
  }
}
