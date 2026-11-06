import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type { ChangeSet, OperationResult } from "@underleaf/contracts/agent/results"
import type { UnderleafDocument } from "@underleaf/document-core/schema"

export type OperationSuccessResult = Extract<OperationResult, { ok: true }>
export type OperationSource = "website" | "cli" | "mcp" | "internal"

/** Actor data is audit metadata and must never be copied into the native document. */
export interface OperationActor {
  source: OperationSource
  principalId?: string
  grantId?: string
}

export interface RepositoryDocument {
  target: DocumentTarget
  document: UnderleafDocument
  revision: string
  serverVersion?: number
  fileDigest?: string
  writable: boolean
}

export type RepositoryReadOutcome =
  | { kind: "found"; snapshot: RepositoryDocument }
  | { kind: "not-found" }
  | { kind: "version-not-visible"; actualVersion?: number }

export interface MutationReceipt {
  operationId: string
  requestHash: string
  result: OperationSuccessResult
  recordedAt: string
}

export interface CommitMutationRequest {
  target: DocumentTarget
  expectedRevision: RevisionExpectation
  operationId: string
  requestHash: string
  document: UnderleafDocument
  actor: OperationActor
  applied: boolean
  changes: ChangeSet
  /** One line for version history: the caller's reason, or what the operations did. */
  summary?: string
  diagnostics: OperationSuccessResult["diagnostics"]
  /** Durable local journals persist this intended result before replacing a file. */
  preparedResult: OperationSuccessResult
}

export type CommitMutationOutcome =
  | { kind: "committed"; receipt: MutationReceipt }
  | { kind: "conflict"; currentRevision: string; currentServerVersion?: number }
  | { kind: "operation-id-reused" }
  | { kind: "unknown"; traceId?: string }

/**
 * Persistence adapter for immutable V2 documents. `commitMutation` must compare
 * the supplied expectation and store the operation receipt atomically.
 */
export interface DocumentRepository {
  read(
    target: DocumentTarget,
    options?: { minimumServerVersion?: number },
    signal?: AbortSignal,
  ): Promise<RepositoryReadOutcome>
  findMutationReceipt(
    target: DocumentTarget,
    operationId: string,
    signal?: AbortSignal,
  ): Promise<MutationReceipt | null>
  commitMutation(request: CommitMutationRequest, signal?: AbortSignal): Promise<CommitMutationOutcome>
  /**
   * A repository that can merge concurrent changes (a live room) may accept an
   * expectation that no longer matches exactly. It still decides at commit
   * time whether the touched content changed since that expectation.
   */
  acceptsExpectation?(expected: RevisionExpectation): boolean
}

export interface DocumentSummary {
  target: DocumentTarget
  title: string
  updatedAt: string
  revision: string
  serverVersion?: number
  starred: boolean
  trashed: boolean
}

export type DocumentCollectionTarget =
  | { kind: "cloud"; profile: string }
  | { kind: "local"; rootPath: string }

export interface DocumentListRequest {
  scope: DocumentCollectionTarget
  query?: string
  cursor?: string
  limit: number
  includeTrashed?: boolean
}

export interface DocumentListResult {
  documents: readonly DocumentSummary[]
  nextCursor?: string
  truncated: boolean
}

/** Lifecycle adapters keep storage, ownership, asset copying, and CAS semantics at the boundary. */
export interface DocumentLifecyclePort {
  list(request: DocumentListRequest, actor: OperationActor, signal?: AbortSignal): Promise<DocumentListResult>
  create(request: {
    scope: DocumentCollectionTarget
    operationId: string
    actor: OperationActor
    /** Local only: the file name inside the collection folder. */
    fileName?: string
  } & ({ document: UnderleafDocument } | { title: string }), signal?: AbortSignal): Promise<{ target: DocumentTarget; revision: string; serverVersion?: number }>
  rename(request: {
    target: DocumentTarget
    title: string
    expectedRevision: RevisionExpectation
    operationId: string
    actor: OperationActor
  }, signal?: AbortSignal): Promise<OperationSuccessResult>
  duplicate(request: {
    target: DocumentTarget
    operationId: string
    expectedRevision: RevisionExpectation
    actor: OperationActor
  }, signal?: AbortSignal): Promise<{ target: DocumentTarget; revision: string; serverVersion?: number }>
  setStarred(request: {
    target: DocumentTarget
    starred: boolean
    expectedRevision: RevisionExpectation
    operationId: string
    actor: OperationActor
  }, signal?: AbortSignal): Promise<OperationSuccessResult>
  trash(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    actor: OperationActor
  }, signal?: AbortSignal): Promise<OperationSuccessResult>
  restore(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    actor: OperationActor
  }, signal?: AbortSignal): Promise<OperationSuccessResult>
  delete(request: {
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
    actor: OperationActor
  }, signal?: AbortSignal): Promise<OperationSuccessResult>
}
