import { OPERATION_RESULT_SCHEMA, type OperationResult } from "@underleaf/contracts/agent/results"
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
  snapshotId: string
  target: DocumentTarget
  revision: string
  createdAt: string
  reason?: string
  actor?: OperationActor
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
}

export type SyncState = "local-only" | "remote-only" | "clean" | "offline" | "conflict"

export interface SyncStatusResult {
  state: SyncState
  localTarget: Extract<DocumentTarget, { kind: "local" }>
  cloudTarget?: Extract<DocumentTarget, { kind: "cloud" }>
  localRevision?: string
  cloudRevision?: string
  message?: string
}

export interface SyncServicePort {
  status(request: { localTarget: Extract<DocumentTarget, { kind: "local" }>; cloudTarget?: Extract<DocumentTarget, { kind: "cloud" }> }, signal?: AbortSignal): Promise<SyncStatusResult>
  pull(request: { cloudTarget: Extract<DocumentTarget, { kind: "cloud" }>; destinationPath: string; operationId: string; overwrite?: boolean }, signal?: AbortSignal): Promise<{ target: Extract<DocumentTarget, { kind: "local" }>; revision: string; fileDigest: string }>
  push(request: {
    localTarget: Extract<DocumentTarget, { kind: "local" }>
    cloudTarget?: Extract<DocumentTarget, { kind: "cloud" }>
    createAt?: { profile: string }
    operationId: string
    expectedRevision?: RevisionExpectation
    expectedLocalDigest?: string
  }, signal?: AbortSignal): Promise<{ target: Extract<DocumentTarget, { kind: "cloud" }>; revision: string; serverVersion: number }>
  resolve(request: {
    localTarget: Extract<DocumentTarget, { kind: "local" }>
    cloudTarget: Extract<DocumentTarget, { kind: "cloud" }>
    resolution: "keep-local" | "keep-cloud"
    expectedRevision?: RevisionExpectation
    expectedLocalDigest?: string
    operationId: string
  }, signal?: AbortSignal): Promise<SyncStatusResult>
}

export const AI_TURN_STATUSES = [
  "queued", "running", "waiting_user", "waiting_compile", "waiting_continue", "completed", "failed", "cancelled",
] as const
export const AI_TURN_STATUS_SCHEMA = z.enum(AI_TURN_STATUSES)
export type AiTurnStatus = z.infer<typeof AI_TURN_STATUS_SCHEMA>

export const AI_TURN_RESUME_SCHEMA = z.discriminatedUnion("kind", [
  z.object({
    handle: z.string().trim().min(1).max(256),
    kind: z.literal("answer"),
    questionId: z.string().trim().min(1).max(256),
    question: z.string().max(10_000).optional(),
    options: z.array(z.string().max(1000)).max(100).optional(),
    attempt: z.number().int().nonnegative().optional(),
  }).strict(),
  z.object({ handle: z.string().trim().min(1).max(256), kind: z.literal("compile_result") }).strict(),
  z.object({ handle: z.string().trim().min(1).max(256), kind: z.literal("continue") }).strict(),
])
export type AiTurnResumeChallenge = z.infer<typeof AI_TURN_RESUME_SCHEMA>

export const AI_TURN_SNAPSHOT_METADATA_SCHEMA = z.object({
  baseDraftVersion: z.number().int().nonnegative().optional(),
  baseDraftDigest: z.string().trim().min(1).max(256).optional(),
  checkpointVersion: z.number().int().nonnegative().optional(),
  checkpointDigest: z.string().trim().min(1).max(256).optional(),
  staged: z.boolean(),
  acknowledged: z.boolean(),
}).strict()
export type AiTurnSnapshotMetadata = z.infer<typeof AI_TURN_SNAPSHOT_METADATA_SCHEMA>

export const AI_TURN_SUMMARY_SCHEMA = z.object({
  sessionId: z.string().trim().min(1).max(256),
  turnId: z.string().trim().min(1).max(256),
  status: AI_TURN_STATUS_SCHEMA,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  canCancel: z.boolean(),
  summary: z.string().max(2000).optional(),
  resume: AI_TURN_RESUME_SCHEMA.optional(),
  snapshot: AI_TURN_SNAPSHOT_METADATA_SCHEMA.optional(),
  error: z.object({ code: z.string().trim().min(1).max(128), message: z.string().trim().min(1).max(2000) }).strict().optional(),
}).strict()
export type AiTurnSummary = z.infer<typeof AI_TURN_SUMMARY_SCHEMA>

export const AI_TURN_MESSAGE_SCHEMA = z.object({
  id: z.string().trim().min(1).max(256),
  turnId: z.string().trim().min(1).max(256),
  sequence: z.number().int().positive(),
  role: z.enum(["user", "assistant"]),
  displayKind: z.enum(["text", "activity", "question", "warning", "error"]),
  content: z.string().max(100_000),
  createdAt: z.string().datetime(),
}).strict()
export type AiTurnMessage = z.infer<typeof AI_TURN_MESSAGE_SCHEMA>

export const AI_TURN_READ_RESULT_SCHEMA = z.object({
  turn: AI_TURN_SUMMARY_SCHEMA,
  messages: z.array(AI_TURN_MESSAGE_SCHEMA).max(100),
  nextCursor: z.string().max(1024).optional(),
  truncated: z.boolean(),
}).strict()
export type AiTurnReadResult = z.infer<typeof AI_TURN_READ_RESULT_SCHEMA>

const AI_RESUME_IDENTITY_SCHEMA = z.object({
  profile: z.string().trim().min(1).max(64),
  sessionId: z.string().trim().min(1).max(256),
  turnId: z.string().trim().min(1).max(256),
  resumeHandle: z.string().trim().min(1).max(256),
}).strict()
export const AI_RESUME_REQUEST_SCHEMA = z.discriminatedUnion("type", [
  AI_RESUME_IDENTITY_SCHEMA.extend({ type: z.literal("compile_result"), ok: z.boolean(), diagnostics: z.array(z.string().max(10_000)).max(100).optional() }),
  AI_RESUME_IDENTITY_SCHEMA.extend({ type: z.literal("continue") }),
])
export type AiResumeRequest = z.infer<typeof AI_RESUME_REQUEST_SCHEMA>
export const AI_ANSWER_REQUEST_SCHEMA = AI_RESUME_IDENTITY_SCHEMA.extend({
  questionId: z.string().trim().min(1).max(256),
  answer: z.string().trim().min(1).max(100_000),
}).strict()
export type AiAnswerRequest = z.infer<typeof AI_ANSWER_REQUEST_SCHEMA>

export const AI_APPLY_TURN_RESULT_SCHEMA = z.object({
  turn: AI_TURN_SUMMARY_SCHEMA,
  operation: OPERATION_RESULT_SCHEMA,
}).strict()
export type AiApplyTurnResult = z.infer<typeof AI_APPLY_TURN_RESULT_SCHEMA>

export interface AiSessionSummary {
  sessionId: string
  title: string
  updatedAt: string
  status: AiTurnStatus | "idle"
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

export const AI_SESSION_EXPORT_MESSAGE_SCHEMA = z.object({
  id: z.string().trim().min(1).max(256),
  turnId: z.string().trim().min(1).max(256),
  sequence: z.number().int().positive(),
  role: z.enum(["user", "assistant"]),
  displayKind: z.enum(["text", "activity", "question", "warning", "error"]),
  content: z.string().max(100_000),
  createdAt: z.string().datetime(),
}).strict()
export type AiSessionExportMessage = z.infer<typeof AI_SESSION_EXPORT_MESSAGE_SCHEMA>

export const AI_SESSION_EXPORT_RESULT_SCHEMA = z.object({
  format: z.literal("underleaf-ai-session"),
  schemaVersion: z.literal(1),
  session: z.object({
    sessionId: z.string().trim().min(1).max(256),
    title: z.string().max(200),
    updatedAt: z.string().datetime(),
    status: z.enum([...AI_TURN_STATUSES, "idle"] as const),
  }).strict(),
  messages: z.array(AI_SESSION_EXPORT_MESSAGE_SCHEMA).max(100),
  pagination: z.object({
    offset: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(100),
    totalMessages: z.number().int().nonnegative(),
    hasMore: z.boolean(),
    nextCursor: z.string().max(32).optional(),
  }).strict(),
}).strict()
export type AiSessionExportResult = z.infer<typeof AI_SESSION_EXPORT_RESULT_SCHEMA>

export interface AiServicePort {
  run(request: {
    target: DocumentTarget
    operationId: string
    prompt: string
    sessionId?: string
    options?: Readonly<Record<string, RuntimeJsonValue>>
  }, actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary>
  listSessions(request: { profile: string; cursor?: string; limit: number }, signal?: AbortSignal): Promise<{ sessions: readonly AiSessionSummary[]; nextCursor?: string; truncated: boolean }>
  readSession(request: { profile: string; sessionId: string; cursor?: string; limit: number }, signal?: AbortSignal): Promise<{ session: AiSessionSummary; messages: readonly RuntimeJsonValue[]; nextCursor?: string; truncated: boolean }>
  exportSession(request: { profile: string; sessionId: string; cursor?: string; limit: number; maxBytes: number }, signal?: AbortSignal): Promise<AiSessionExportResult>
  readTurn(request: { profile: string; sessionId: string; turnId: string; cursor?: string; limit: number }, signal?: AbortSignal): Promise<AiTurnReadResult>
  resume(request: AiResumeRequest, actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary>
  answer(request: { profile: string; sessionId: string; turnId: string; resumeHandle: string; questionId: string; answer: string }, actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary>
  applyTurn(request: { profile: string; sessionId: string; turnId: string; target: DocumentTarget; expectedRevision: RevisionExpectation; operationId: string }, actor: OperationActor, signal?: AbortSignal): Promise<AiApplyTurnResult>
  steer(request: { profile: string; sessionId: string; message: string; operationId: string }, actor: OperationActor, signal?: AbortSignal): Promise<AiSessionSummary>
  cancel(request: { profile: string; sessionId: string }, signal?: AbortSignal): Promise<AiSessionSummary>
}

export interface RuntimeArtifactResult {
  artifact: ArtifactHandle
  /** A path exists only on the machine running this runtime. */
  path?: string
}
