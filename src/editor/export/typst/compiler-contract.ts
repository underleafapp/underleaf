import type { EngineStatus } from "@/lib/compile-store"
import type { CompileResult } from "@/lib/typst"
import type { Value, TypstSerializeOptions, SourceMapEntry } from "./types"
import type { SerializeDocumentResult } from "./serialize-document"
import type { WorkerAsset } from "./worker-rpc"

/** Lifecycle states exposed by the isolated Typst compiler boundary. */
export type CompilerLifecycleState = "idle" | "warming" | "ready" | "compiling" | "failed" | "disposed"

export interface CompilerHealth {
  lifecycle: CompilerLifecycleState
  engineStatus: EngineStatus
  progress: number | null
  protocolVersion: number
}

/**
 * The renderer-facing compiler contract. Keeping this interface separate from
 * the worker transport lets previews, exports, and future compiler backends
 * share the same lifecycle and cancellation semantics.
 */
export interface TypstCompilerClient {
  readonly protocolVersion: number
  warm(signal?: AbortSignal): Promise<void>
  prepare(
    value: Value,
    options: TypstSerializeOptions,
    assets?: WorkerAsset[],
    signal?: AbortSignal,
  ): Promise<SerializeDocumentResult>
  compile(
    source: string,
    images?: Array<{ id: string; file: File }>,
    sourceMap?: SourceMapEntry[],
    signal?: AbortSignal,
  ): Promise<CompileResult>
  equation(equation: string, isBlock: boolean, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>
  health(): Promise<CompilerHealth>
  dispose(): Promise<void>
}
