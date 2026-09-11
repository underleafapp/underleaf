import { z } from "zod"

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
  variables: z.array(z.record(z.string(), z.unknown())).max(500).default([]),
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

export interface AgentTurnRecoveryPayload {
  protocolVersion: typeof AGENT_PROTOCOL_VERSION
  sessionId: string
  turnId: string
  draftId: string
  status: AgentTurnStatus
  acknowledged: boolean
  lastEventId: number
  error?: {
    code: string
    message: string
  }
  resumeState?: {
    token: string
    kind: "answer" | "compile_result" | "continue"
    questionId?: string
    question?: string
    options?: string[]
    attempt?: number
  }
  snapshotMetadata?: {
    baseDraftVersion: number
    baseDraftDigest: string
    checkpointVersion?: number
    checkpointDigest?: string
  }
  stagedSnapshot?: {
    title: string
    content: unknown[]
    publishing: Record<string, unknown>
    variables: unknown[]
    cloudVersion: number
    digest: string
  } | null
  messages: Array<{
    id: string
    turnId: string
    sequence: number
    role: "user" | "assistant"
    displayKind: "text" | "activity" | "question" | "warning" | "error"
    content: string | Record<string, unknown>
    createdAt: number
  }>
  uncommittedSteers?: Array<{
    id: string
    clientMessageId: string
    input: string
    attachments: CanonicalAttachment[]
    status: AgentTurnSteerStatus
    createdAt: number
  }>
}
