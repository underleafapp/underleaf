import type { OperationResult } from "@underleaf/contracts/agent/results"
import type { ArtifactHandle } from "@underleaf/contracts/agent/jobs"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import type { NativeDocumentState } from "@underleaf/document-core/operations"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import type { OperationActor, OperationSuccessResult } from "./documents"
import { z } from "zod"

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
  visibility: "personal" | "marketplace"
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
  list(request: { profile: string; query?: string; cursor?: string; limit: number }, signal?: AbortSignal): Promise<TemplateListResult>
  read(request: { profile: string; templateId: string }, signal?: AbortSignal): Promise<{ summary: TemplateSummary; definition: TemplateDefinition }>
  save(request: {
    profile: string
    templateId?: string
    operationId: string
    expectedRevision?: string
    definition: TemplateDefinition
  }, actor: OperationActor, signal?: AbortSignal): Promise<TemplateSummary>
  delete(request: { profile: string; templateId: string; operationId: string; expectedRevision: string }, actor: OperationActor, signal?: AbortSignal): Promise<TemplateDeleteResult>
  apply(request: {
    profile: string
    templateId: string
    target: DocumentTarget
    expectedRevision: RevisionExpectation
    operationId: string
  }, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult>
  publish(request: { profile: string; templateId: string; operationId: string; expectedRevision: string }, actor: OperationActor, signal?: AbortSignal): Promise<TemplateSummary>
  upvote(request: { profile: string; templateId: string; operationId: string }, actor: OperationActor, signal?: AbortSignal): Promise<{ templateId: string; upvoted: boolean }>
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

/**
 * One-way copies between a project file and a cloud document. Nothing links
 * the two afterwards: each copy is an independent document.
 */
export interface DocumentCopyPort {
  /** Create a new cloud document from a local file. */
  toCloud(request: {
    localTarget: Extract<DocumentTarget, { kind: "local" }>
    profile: string
    operationId: string
  }, signal?: AbortSignal): Promise<{ target: Extract<DocumentTarget, { kind: "cloud" }>; revision: string; serverVersion: number }>
  /** Write a cloud document to a self-contained local file. */
  toFile(request: {
    cloudTarget: Extract<DocumentTarget, { kind: "cloud" }>
    destinationPath: string
    overwrite?: boolean
  }, signal?: AbortSignal): Promise<{ target: Extract<DocumentTarget, { kind: "local" }>; revision: string; fileDigest: string }>
}

export const ACCOUNT_OVERVIEW_SCHEMA = z.object({
  profile: z.string().trim().min(1).max(64),
  user: z.object({
    id: z.string().trim().min(1).max(256),
    email: z.string().max(320),
    name: z.string().max(256).nullable(),
    plan: z.string().trim().min(1).max(80),
  }).strict(),
  usage: z.object({
    history: z.array(z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      total: z.number().finite().nonnegative(),
      free: z.number().finite().nonnegative(),
      user: z.number().finite().nonnegative(),
    }).strict()).max(31),
    today: z.object({
      totalUsed: z.number().finite().nonnegative(),
      totalLimit: z.number().finite().nonnegative(),
      totalRemaining: z.number().finite().nonnegative(),
      freeUsed: z.number().finite().nonnegative(),
      freeLimit: z.number().finite().nonnegative(),
      freeRemaining: z.number().finite().nonnegative(),
      userUsed: z.number().finite().nonnegative(),
      userLimit: z.number().finite().nonnegative(),
      userRemaining: z.number().finite().nonnegative(),
      userDailyUsed: z.number().finite().nonnegative().optional(),
      userDailyLimit: z.number().finite().nonnegative().optional(),
      userDailyRemaining: z.number().finite().nonnegative().optional(),
      userWeeklyUsed: z.number().finite().nonnegative().optional(),
      userWeeklyLimit: z.number().finite().nonnegative().optional(),
      userWeeklyRemaining: z.number().finite().nonnegative().optional(),
      period: z.enum(["day", "week"]).optional(),
      periodKey: z.string().max(32).optional(),
    }).strict(),
  }).strict(),
  management: z.object({
    settingsUrl: z.string().url(),
    usageUrl: z.string().url(),
    billingUrl: z.string().url(),
    agentConnectionsUrl: z.string().url(),
  }).strict(),
}).strict()
export type AccountOverview = z.infer<typeof ACCOUNT_OVERVIEW_SCHEMA>

export interface AccountServicePort {
  overview(request: { profile: string }, signal?: AbortSignal): Promise<AccountOverview>
}

export interface RuntimeArtifactResult {
  artifact: ArtifactHandle
  /** A path exists only on the machine running this runtime. */
  path?: string
}
