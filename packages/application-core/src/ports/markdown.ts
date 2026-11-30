import type { NativeDocumentState, NativeOperationDiagnostic } from "@underleaf/document-core/operations"
import type { NativeOperationRequest } from "@underleaf/contracts/agent/operations"

type MaybePromise<T> = T | Promise<T>

/** One top-level block of Underleaf Markdown. */
export interface CompactBlock {
  markdown: string
  /** Separator after the previous block: list items are tight, everything else is a paragraph break. */
  joinPrevious: "\n" | "\n\n"
}

/** Renders native blocks as Underleaf Markdown; supplied by the runtime that owns the Markdown codec. */
export interface CompactReadRenderer {
  render(nodes: readonly unknown[], context: { documentIds: ReadonlySet<string> }): MaybePromise<readonly CompactBlock[]>
}

export type ExpandedOperations =
  | { ok: true; operations: NativeOperationRequest[]; diagnostics: NativeOperationDiagnostic[]; sourceIndexes: number[] }
  | { ok: false; error: string; operationIndex: number; failures?: Array<{ operationIndex: number; error: string }> }

/**
 * Expands operations that need the Markdown codec (`insertMarkdown`,
 * `replaceWithMarkdown`) into native operations before the pure engine runs.
 * Generated IDs must derive from `operationId` so retries are idempotent.
 */
export type OperationExpander = (
  state: NativeDocumentState,
  operations: readonly NativeOperationRequest[],
  operationId: string,
) => MaybePromise<ExpandedOperations>

export const MARKDOWN_OPERATION_NAMES: ReadonlySet<string> = new Set(["insertMarkdown", "replaceWithMarkdown", "replaceText", "updatePublishing"])
