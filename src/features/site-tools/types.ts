import type {
  NativeDocumentState,
} from "@underleaf/document-core/operations"
import type { DocumentContent, PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"

export type DocumentToolName =
  | "getDocumentContext"
  | "readDocument"
  | "applyDocumentChanges"
  | "compileDocument"
  | "showChanges"
  | "undoDocumentChanges"

export type ToolDocumentSnapshot = NativeDocumentState

export interface DocumentToolRead {
  documentId: string
  revision: string
  snapshot: ToolDocumentSnapshot
  writable: boolean
}

export interface DocumentToolPort {
  /** Must return current unsaved editor content and metadata, never a cloud copy. */
  read(): DocumentToolRead
  /** Apply one already-validated whole-document snapshot through Plate history. */
  apply(snapshot: ToolDocumentSnapshot): void
  /** Await the editor's existing save barrier. */
  save(signal: AbortSignal): Promise<{ success: boolean }>
  /** Compile the captured snapshot with the live editor's existing Typst pipeline. */
  compile(snapshot: ToolDocumentSnapshot, signal: AbortSignal): Promise<{ success: boolean; diagnostics: string[] }>
  /** Undo only when the adapter confirms the expected applied revision is current. */
  undo?(expectedAppliedRevision: string): boolean
}

export type ToolDocumentPort = DocumentToolPort

export type ToolActivityStatus = "running" | "succeeded" | "partial" | "failed" | "cancelled"

export interface NodeChangeDetail {
  id: string
  kind: "added" | "removed" | "modified" | "moved"
  before?: { type: string; preview: string }
  after?: { type: string; preview: string }
}

export interface MetadataChangeSummary {
  title?: { before: string; after: string }
  publishing?: { before: Record<string, unknown>; after: Record<string, unknown>; truncated?: boolean }
  variables?: {
    beforeCount: number
    afterCount: number
    before: VariableDefinition[]
    after: VariableDefinition[]
    truncated?: boolean
  }
}

export interface ChangeSummary {
  beforeNodeCount: number
  afterNodeCount: number
  changedNodeIds: string[]
  details: NodeChangeDetail[]
  metadataChanged: boolean
  metadata?: MetadataChangeSummary
  truncated?: boolean
}

export interface ToolServiceError {
  code: string
  message: string
}

export interface ToolServiceResult {
  success: boolean
  toolName: DocumentToolName
  error?: ToolServiceError
  applied?: boolean
  saved?: boolean
  documentId?: string
  revision?: string
  appliedRevision?: string
  title?: string
  publishing?: PublishingSettings
  variables?: VariableDefinition[]
  variablesTruncated?: boolean
  publishingTruncated?: boolean
  manifest?: string
  manifestTruncated?: boolean
  nodes?: DocumentContent
  nodesTruncated?: boolean
  changes?: ChangeSummary
  diagnostics?: string[]
  writable?: boolean
}

export interface ToolActivity {
  id: string
  toolName: DocumentToolName
  status: ToolActivityStatus
  message: string
  startedAt: number
  updatedAt: number
  result?: ToolServiceResult
  appliedRevision?: string
}

export interface DocumentToolService {
  execute(name: string, args?: unknown, signal?: AbortSignal): Promise<ToolServiceResult>
  subscribe(listener: (activity: ToolActivity | null) => void): () => void
  getActivity(): ToolActivity | null
  cancel(): void
  dispose(): void
}

export interface DocumentToolServiceOptions {
  maxOperations?: number
  maxBatchBytes?: number
  maxCachedOperations?: number
  saveTimeoutMs?: number
  compileTimeoutMs?: number
  readNodeLimit?: number
  readByteLimit?: number
}
