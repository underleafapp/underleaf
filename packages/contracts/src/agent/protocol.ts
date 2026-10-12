import { z } from "zod"
export { computeAgentDocumentDigest } from "./document-digest"

const variableSchema = z.object({ key: z.string(), value: z.string() })

/**
 * Runtime-neutral Protocol Version 3 wire contract shared by browser and
 * Cloudflare Pages Functions.
 *
 * All requests and SSE envelopes MUST specify protocolVersion: 3.
 * Any other version, missing version, or legacy format is rejected with
 * AGENT_PROTOCOL_UNSUPPORTED. This module contains only schemas, pure helpers,
 * and types; adapters belong in client or Worker feature modules.
 */
export const AGENT_PROTOCOL_VERSION = 3 as const

export const MAX_ATTACHMENTS_PER_TURN = 10
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024 // 8 MiB per file

export const agentTurnStatusSchema = z.enum([
  "queued",
  "running",
  "waiting_user",
  "waiting_compile",
  "waiting_continue",
  "completed",
  "failed",
  "cancelled",
])
export type AgentTurnStatus = z.infer<typeof agentTurnStatusSchema>

export const TERMINAL_TURN_STATUSES = new Set<AgentTurnStatus>(["completed", "failed", "cancelled"])
export const ACTIVE_TURN_STATUSES = new Set<AgentTurnStatus>(["queued", "running", "waiting_user", "waiting_compile", "waiting_continue"])

export function isTerminalTurnStatus(status: AgentTurnStatus): boolean {
  return TERMINAL_TURN_STATUSES.has(status)
}

export function isActiveTurnStatus(status: AgentTurnStatus): boolean {
  return ACTIVE_TURN_STATUSES.has(status)
}

export const canonicalAttachmentSchema = z.object({
  url: z.string().min(1),
  contentType: z.string().min(1),
  filename: z.string().max(500).optional(),
  size: z.number().int().nonnegative().max(MAX_ATTACHMENT_BYTES).optional(),
}).strict()
export type CanonicalAttachment = z.infer<typeof canonicalAttachmentSchema>

export const documentSnapshotV2Schema = z.object({
  id: z.string().min(1).optional(),
  title: z.string().max(500).default("Untitled document"),
  content: z.array(z.record(z.string(), z.unknown())).max(500),
  publishing: z.record(z.string(), z.unknown()).default({}),
  variables: z.array(variableSchema).max(500).default([]),
}).strict()
export type DocumentSnapshotV2 = z.infer<typeof documentSnapshotV2Schema>

export const agentReasoningEffortSchema = z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"])
export type AgentReasoningEffort = z.infer<typeof agentReasoningEffortSchema>

export const agentStartRequestSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  type: z.literal("start"),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  modelPreference: z.string().max(100).optional(),
  reasoningEffort: agentReasoningEffortSchema.optional(),
  message: z.string().min(1).max(100_000),
  attachments: z.array(canonicalAttachmentSchema).max(MAX_ATTACHMENTS_PER_TURN).default([]),
  savedDraftVersion: z.number().int().nonnegative(),
  baseDigest: z.string().regex(/^[0-9a-f]{8}$/i),
  document: documentSnapshotV2Schema,
}).strict()

export const agentStartQueuedRequestSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  type: z.literal("start_queued"),
  sessionId: z.string().min(1),
  submissionId: z.string().min(1).optional(),
  draftId: z.string().min(1),
  savedDraftVersion: z.number().int().nonnegative(),
  baseDigest: z.string().regex(/^[0-9a-f]{8}$/i),
  document: documentSnapshotV2Schema,
}).strict()

export const agentAnswerRequestSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  type: z.literal("answer"),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  resumeToken: z.string().min(1),
  questionId: z.string().min(1),
  answer: z.string().min(1).max(100_000),
}).strict()

export const agentCompileResultRequestSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  type: z.literal("compile_result"),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  resumeToken: z.string().min(1),
  ok: z.boolean(),
  diagnostics: z.array(z.string().max(10_000)).max(100).default([]),
}).strict()

export const agentContinueRequestSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  type: z.literal("continue"),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  resumeToken: z.string().min(1),
}).strict()

export const agentRequestSchema = z.discriminatedUnion("type", [
  agentStartRequestSchema,
  agentStartQueuedRequestSchema,
  agentAnswerRequestSchema,
  agentCompileResultRequestSchema,
  agentContinueRequestSchema,
])
export type AgentRequest = z.infer<typeof agentRequestSchema>
export type AgentStartRequest = z.infer<typeof agentStartRequestSchema>
export type AgentStartQueuedRequest = z.infer<typeof agentStartQueuedRequestSchema>
export type AgentAnswerRequest = z.infer<typeof agentAnswerRequestSchema>
export type AgentCompileResultRequest = z.infer<typeof agentCompileResultRequestSchema>
export type AgentContinueRequest = z.infer<typeof agentContinueRequestSchema>

export const agentQueuedSubmissionStatusSchema = z.enum(["pending", "promoted", "removed"])
export type AgentQueuedSubmissionStatus = z.infer<typeof agentQueuedSubmissionStatusSchema>

export const agentQueuedSubmissionSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  clientMessageId: z.string().min(1),
  message: z.string().min(1).max(100_000),
  attachments: z.array(canonicalAttachmentSchema).default([]),
  modelPreference: z.string().max(100).optional(),
  reasoningEffort: agentReasoningEffortSchema.optional(),
  position: z.number().int().nonnegative(),
  status: agentQueuedSubmissionStatusSchema,
  promotedTurnId: z.string().optional(),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
}).strict()
export type QueuedSubmission = z.infer<typeof agentQueuedSubmissionSchema>

export const agentTurnSteerStatusSchema = z.enum(["accepted", "claimed", "applied", "failed", "withdrawn"])
export type AgentTurnSteerStatus = z.infer<typeof agentTurnSteerStatusSchema>

export const agentTurnSteerSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  targetTurnId: z.string().min(1),
  clientMessageId: z.string().min(1),
  input: z.string().min(1).max(100_000),
  attachments: z.array(canonicalAttachmentSchema).default([]),
  status: agentTurnSteerStatusSchema,
  error: z.string().optional(),
  claimedAt: z.number().int().positive().optional(),
  appliedAt: z.number().int().positive().optional(),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
}).strict()
export type TurnSteer = z.infer<typeof agentTurnSteerSchema>

/** Runtime contracts for queue and steering responses consumed by the browser. */
export const agentQueueListResponseSchema = z.object({
  queueRevision: z.number().int().nonnegative(),
  submissions: z.array(agentQueuedSubmissionSchema),
}).strict()
export type AgentQueueListResponse = z.infer<typeof agentQueueListResponseSchema>

export const agentQueueSubmissionResponseSchema = z.object({
  ok: z.boolean(),
  submission: agentQueuedSubmissionSchema,
  queueRevision: z.number().int().nonnegative(),
}).strict()
export type AgentQueueSubmissionResponse = z.infer<typeof agentQueueSubmissionResponseSchema>

export const agentQueueDeleteResponseSchema = z.object({
  ok: z.boolean(),
  removedId: z.string().min(1),
  queueRevision: z.number().int().nonnegative(),
}).strict()
export type AgentQueueDeleteResponse = z.infer<typeof agentQueueDeleteResponseSchema>

export const agentQueueReorderResponseSchema = z.object({
  ok: z.literal(true),
  queueRevision: z.number().int().nonnegative(),
  submissions: z.array(agentQueuedSubmissionSchema),
}).strict()
export type AgentQueueReorderResponse = z.infer<typeof agentQueueReorderResponseSchema>

export const agentSteerResponseSchema = z.object({
  ok: z.literal(true),
  steer: agentTurnSteerSchema,
}).strict()
export type AgentSteerResponse = z.infer<typeof agentSteerResponseSchema>

export const queueEnqueueRequestSchema = z.object({
  clientMessageId: z.string().min(1),
  message: z.string().min(1).max(100_000),
  attachments: z.array(canonicalAttachmentSchema).max(MAX_ATTACHMENTS_PER_TURN).default([]),
  modelPreference: z.string().max(100).optional(),
  reasoningEffort: agentReasoningEffortSchema.optional(),
}).strict()
export type QueueEnqueueRequest = z.infer<typeof queueEnqueueRequestSchema>

export const queueUpdateRequestSchema = z.object({
  message: z.string().min(1).max(100_000).optional(),
  attachments: z.array(canonicalAttachmentSchema).max(MAX_ATTACHMENTS_PER_TURN).optional(),
  modelPreference: z.string().max(100).optional(),
  reasoningEffort: agentReasoningEffortSchema.optional(),
}).strict()
export type QueueUpdateRequest = z.infer<typeof queueUpdateRequestSchema>

export const queueReorderRequestSchema = z.object({
  expectedQueueRevision: z.number().int().nonnegative(),
  orderedSubmissionIds: z.array(z.string().min(1)).min(1),
}).strict()
export type QueueReorderRequest = z.infer<typeof queueReorderRequestSchema>

export const steerTurnRequestSchema = z.object({
  clientMessageId: z.string().min(1),
  message: z.string().min(1).max(100_000).optional(),
  input: z.string().min(1).max(100_000).optional(),
  attachments: z.array(canonicalAttachmentSchema).max(MAX_ATTACHMENTS_PER_TURN).default([]),
}).refine((data) => Boolean(data.message || data.input), {
  message: "Either message or input is required",
})
export type SteerTurnRequest = z.infer<typeof steerTurnRequestSchema>

export const protocolHeaderSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  eventId: z.number().int().positive(),
})

export const agentEventSchema = z.discriminatedUnion("type", [
  protocolHeaderSchema.extend({
    type: z.literal("turn_started"),
    acceptedAt: z.number().int().positive(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("status"),
    status: z.enum(["thinking", "executing", "compiling", "waiting"]),
    message: z.string().optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("activity"),
    kind: z.string().min(1),
    message: z.string().min(1),
    detail: z.unknown().optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("question"),
    questionId: z.string().min(1),
    question: z.string().min(1),
    options: z.array(z.string()).optional(),
    resumeToken: z.string().min(1),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("compile_requested"),
    resumeToken: z.string().min(1),
    attempt: z.number().int().positive(),
    snapshot: z.object({
      version: z.number().int().nonnegative(),
      digest: z.string().min(1),
    }).optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("continuation_available"),
    resumeToken: z.string().min(1),
    reason: z.enum(["step_limit", "timeout"]),
    expiresAt: z.number().int().positive(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("turn_finished"),
    outcome: z.enum(["completed", "waiting_user", "waiting_compile", "waiting_continue"]),
    message: z.string().optional(),
    snapshot: z.object({
      version: z.number().int().nonnegative(),
      digest: z.string().regex(/^[0-9a-f]{8}$/i),
    }).optional(),
    document: documentSnapshotV2Schema.optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("turn_failed"),
    code: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean().default(false),
    retryAfter: z.number().int().nonnegative().optional(),
    traceId: z.string().min(1).optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("turn_cancelled"),
    message: z.string().optional(),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("steer_applied"),
    steerId: z.string().min(1),
    clientMessageId: z.string().min(1),
    message: z.string().min(1),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("title_updated"),
    title: z.string().min(1),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("heartbeat"),
  }),
])
export type AgentEvent = z.infer<typeof agentEventSchema>

const agentRecoveryMessageSchema = z.object({
  id: z.string().min(1),
  turnId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  role: z.enum(["user", "assistant"]),
  displayKind: z.enum(["text", "activity", "question", "warning", "error"]),
  content: z.string(),
  createdAt: z.number().int().nonnegative(),
}).strict()

const agentStagedSnapshotFields = {
  cloudVersion: z.number().int().nonnegative(),
  digest: z.string().min(1),
  initialContent: documentSnapshotV2Schema.shape.content.optional(),
  initialTitle: documentSnapshotV2Schema.shape.title.optional(),
  initialPublishing: documentSnapshotV2Schema.shape.publishing.optional(),
  initialVariables: documentSnapshotV2Schema.shape.variables.optional(),
  userRequest: z.string().max(100_000).optional(),
  initialDigest: z.string().min(1).max(128).optional(),
  compiledDigest: z.string().min(1).max(128).optional(),
  compileAttempts: z.number().int().nonnegative().max(20).optional(),
}

const agentStagedSnapshotSchema = documentSnapshotV2Schema.extend(agentStagedSnapshotFields).strict()

const agentRecoveryResumeStateSchema = z.object({
  token: z.string().min(1),
  kind: z.enum(["answer", "compile_result", "continue"]),
  questionId: z.string().min(1).optional(),
  question: z.string().min(1).optional(),
  options: z.array(z.string()).optional(),
  attempt: z.number().int().positive().optional(),
}).strict()

const agentRecoverySnapshotMetadataSchema = z.object({
  baseDraftVersion: z.number().int().nonnegative(),
  baseDraftDigest: z.string().min(1),
  checkpointVersion: z.number().int().nonnegative().optional(),
  checkpointDigest: z.string().min(1).optional(),
}).strict()

const agentUncommittedSteerSchema = z.object({
  id: z.string().min(1),
  clientMessageId: z.string().min(1),
  input: z.string().min(1).max(100_000),
  attachments: z.array(canonicalAttachmentSchema),
  status: agentTurnSteerStatusSchema,
  createdAt: z.number().int().nonnegative(),
}).strict()

export const agentTurnRecoveryPayloadSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  draftId: z.string().min(1),
  status: agentTurnStatusSchema,
  acknowledged: z.boolean(),
  lastEventId: z.number().int().nonnegative(),
  error: z.object({ code: z.string().min(1), message: z.string() }).strict().optional(),
  resumeState: agentRecoveryResumeStateSchema.optional(),
  snapshotMetadata: agentRecoverySnapshotMetadataSchema,
  stagedSnapshot: agentStagedSnapshotSchema.nullable(),
  messages: z.array(agentRecoveryMessageSchema),
  uncommittedSteers: z.array(agentUncommittedSteerSchema).optional(),
}).strict()
export type AgentTurnRecoveryPayload = z.infer<typeof agentTurnRecoveryPayloadSchema>

/**
 * Snapshot-only reads still use the recovery endpoint, but the caller does not
 * need to trust the transcript or turn metadata to apply the document. Keep
 * the same key set and nested validators while allowing those fields to be
 * absent in a snapshot-only response.
 */
const agentSnapshotOnlySchema = documentSnapshotV2Schema.extend({
  cloudVersion: z.number().int().nonnegative().optional(),
  digest: z.string().min(1).optional(),
  initialContent: documentSnapshotV2Schema.shape.content.optional(),
  initialTitle: documentSnapshotV2Schema.shape.title.optional(),
  initialPublishing: documentSnapshotV2Schema.shape.publishing.optional(),
  initialVariables: documentSnapshotV2Schema.shape.variables.optional(),
  userRequest: z.string().max(100_000).optional(),
  initialDigest: z.string().min(1).max(128).optional(),
  compiledDigest: z.string().min(1).max(128).optional(),
  compileAttempts: z.number().int().nonnegative().max(20).optional(),
}).strict()

export const agentTurnSnapshotRecoverySchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION).optional(),
  sessionId: z.string().min(1).optional(),
  turnId: z.string().min(1).optional(),
  draftId: z.string().min(1).optional(),
  status: agentTurnStatusSchema.optional(),
  acknowledged: z.boolean().optional(),
  lastEventId: z.number().int().nonnegative().optional(),
  error: z.object({ code: z.string().min(1), message: z.string() }).strict().optional(),
  resumeState: agentRecoveryResumeStateSchema.optional(),
  snapshotMetadata: agentRecoverySnapshotMetadataSchema.partial().optional(),
  stagedSnapshot: agentSnapshotOnlySchema.nullable().optional(),
  messages: z.array(agentRecoveryMessageSchema).optional(),
  uncommittedSteers: z.array(agentUncommittedSteerSchema).optional(),
}).strict()
export type AgentTurnSnapshotRecovery = z.infer<typeof agentTurnSnapshotRecoverySchema>

export const agentSessionMessageSchema = z.object({
  id: z.string().min(1),
  turnId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  role: z.enum(["user", "assistant"]),
  displayKind: z.enum(["text", "activity", "question", "warning", "error"]),
  content: z.string(),
  createdAt: z.number().int().nonnegative(),
}).strict()

export const agentSessionPayloadSchema = z.object({
  id: z.string().min(1).optional(),
  draftId: z.string().min(1).optional(),
  conversationTitle: z.string().optional(),
  title: z.string().optional(),
  messages: z.array(agentSessionMessageSchema),
  activeTurnId: z.string().min(1).optional(),
  activeTurnStatus: agentTurnStatusSchema.optional(),
  createdAt: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative().optional(),
}).strict()
export type AgentSessionPayload = z.infer<typeof agentSessionPayloadSchema>

export function parseAgentEvent(value: unknown): AgentEvent {
  return agentEventSchema.parse(value)
}

export function safeParseAgentEvent(value: unknown): ReturnType<typeof agentEventSchema.safeParse> {
  return agentEventSchema.safeParse(value)
}

export function parseAgentRequest(value: unknown): AgentRequest {
  return agentRequestSchema.parse(value)
}

export function safeParseAgentRequest(value: unknown): ReturnType<typeof agentRequestSchema.safeParse> {
  return agentRequestSchema.safeParse(value)
}

export function createAgentEvent<T extends AgentEvent["type"]>(
  sessionId: string,
  turnId: string,
  eventId: number,
  type: T,
  payload: Omit<Extract<AgentEvent, { type: T }>, "protocolVersion" | "sessionId" | "turnId" | "eventId" | "type">,
): Extract<AgentEvent, { type: T }> {
  return {
    protocolVersion: AGENT_PROTOCOL_VERSION,
    sessionId,
    turnId,
    eventId,
    type,
    ...payload,
  } as Extract<AgentEvent, { type: T }>
}

export function stableJson(value: unknown): string {
  if (value === undefined) return "null"
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(",")}}`
}

/** Compute a canonical server-side hash of a request input for idempotency. */
export async function computeAgentInputHash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stableJson(value))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}
