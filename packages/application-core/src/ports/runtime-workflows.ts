import type { OperationResult } from "@underleaf/contracts/agent/results"
import type { ArtifactHandle } from "@underleaf/contracts/agent/jobs"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type { NativeDocumentState } from "@underleaf/document-core/operations"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import type { OperationActor, OperationSuccessResult } from "./documents"

export type RuntimeJsonValue = null | boolean | number | string | RuntimeJsonValue[] | { [key: string]: RuntimeJsonValue }

export interface AssetReference {
  assetId: string
  nodeId: string
  mimeType: string
  sha256: string
  byteLength: number
  width?: number
  height?: number
}

export interface AssetListResult {
  assets: readonly AssetReference[]
  nextCursor?: string
  truncated: boolean
}

export interface AssetServicePort {
  list(request: { target: DocumentTarget; cursor?: string; limit: number }, signal?: AbortSignal): Promise<AssetListResult>
  read(request: { target: DocumentTarget; assetId: string }, signal?: AbortSignal): Promise<{ asset: AssetReference; bytes: Uint8Array }>
  add(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    nodeId: string
    mimeType: string
    bytes: Uint8Array
    fileName?: string
  }, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  replace(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    assetId: string
    mimeType: string
    bytes: Uint8Array
    fileName?: string
  }, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
  remove(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    assetId: string
  }, actor: OperationActor, signal?: AbortSignal): Promise<OperationSuccessResult>
}

export interface TemplateDefinition {
  title: string
  description?: string
  state: NativeDocumentState
}

export interface TemplateSummary {
  id: string
  title: string
  description?: string
  updatedAt: string
  revision: string
}

export interface TemplateListResult {
  templates: readonly TemplateSummary[]
  nextCursor?: string
  truncated: boolean
}

export interface TemplateDeleteResult {
  templateId: string
  deleted: true
  operationId: string
  replayed: boolean
}

export interface TemplateServicePort {
  list(request: { query?: string; cursor?: string; limit: number }, signal?: AbortSignal): Promise<TemplateListResult>
  read(request: { templateId: string }, signal?: AbortSignal): Promise<{ summary: TemplateSummary; definition: TemplateDefinition }>
  save(request: {
    templateId?: string
    operationId: string
    expectedRevision?: string
    definition: TemplateDefinition
  }, actor: OperationActor, signal?: AbortSignal): Promise<TemplateSummary>
  delete(request: { templateId: string; operationId: string; expectedRevision: string }, actor: OperationActor, signal?: AbortSignal): Promise<TemplateDeleteResult>
  apply(request: {
    templateId: string
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
  }, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult>
}

export interface HistorySnapshotSummary {
  /** `v12` for saved version 12; any other id is a named checkpoint. */
  snapshotId: string
  /** Every save is a `version`; a `checkpoint` is a snapshot someone named. */
  kind?: "version" | "checkpoint"
  target: DocumentTarget
  /** Content revision; omitted for saved versions, whose document is read on demand. */
  revision?: string
  createdAt: string
  /** The checkpoint's label, or what the version changed. */
  reason?: string
  actor?: OperationActor
  author?: { type: "person" | "agent" | "unknown"; name?: string }
  version?: number
  /** A person's saves close together are listed as one version. */
  versionCount?: number
  /** True when this version is what the document holds now. */
  current?: boolean
}

export interface HistoryListResult {
  snapshots: readonly HistorySnapshotSummary[]
  nextCursor?: string
  truncated: boolean
}

export interface HistoryReadResult {
  snapshot: HistorySnapshotSummary
  documentId: string
  revision: string
  title: string
  publishing: UnderleafDocument["publishing"]
  variables: readonly { key: string; value: string }[]
  content: readonly UnderleafDocument["content"][number][]
  offset: number
  total: number
  truncated: boolean
  nextOffset?: number
}

export interface HistoryServicePort {
  list(request: { target: DocumentTarget; cursor?: string; limit: number }, signal?: AbortSignal): Promise<HistoryListResult>
  read(request: { target: DocumentTarget; snapshotId: string; offset: number; limit: number; maxBytes: number }, signal?: AbortSignal): Promise<HistoryReadResult>
  create(request: { target: DocumentTarget; expectedRevision: RevisionExpectation; operationId: string; reason?: string }, actor: OperationActor, signal?: AbortSignal): Promise<HistorySnapshotSummary>
  diff(request: { target: DocumentTarget; fromSnapshotId: string; toSnapshotId?: string }, signal?: AbortSignal): Promise<{ changes: OperationSuccessResult["changes"]; fromRevision: string; toRevision: string }>
  restore(request: { target: DocumentTarget; snapshotId: string; expectedRevision: RevisionExpectation; operationId: string }, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult>
  /** Roll back the latest change: restore the version saved just before the current one. */
  undo(request: { target: DocumentTarget; expectedRevision: RevisionExpectation; operationId: string; steps?: number }, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult & { restoredSnapshotId?: string }>
}

export interface RuntimeArtifactResult {
  artifact: ArtifactHandle
  /** A path exists only on the machine running this runtime. */
  path?: string
}
