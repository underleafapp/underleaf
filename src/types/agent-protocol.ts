import { z } from "zod"

/**
 * Versioned wire contract shared by the browser and the Pages Function.
 *
 * Keep this file free of browser-only imports: the API bundle imports the
 * schemas directly so malformed requests/events are rejected at the
 * persistence boundary instead of being treated as arbitrary JSON.
 */
export const AGENT_PROTOCOL_VERSION = 2 as const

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

const protocolHeaderSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  sessionId: z.string().min(1),
  turnId: z.string().min(1),
  eventId: z.number().int().nonnegative(),
})

const documentSnapshotSchema = z.object({
  baseDigest: z.string().regex(/^[0-9a-f]{8}$/i).optional(),
  documentDigest: z.string().regex(/^[0-9a-f]{8}$/i).optional(),
  documentRevision: z.number().int().nonnegative().optional(),
  documentCloudVersion: z.number().int().nonnegative().optional(),
}).strict()

const assistantDeltaSchema = protocolHeaderSchema.extend({
  type: z.literal("assistant_delta"),
  content: z.string(),
  kind: z.enum(["text", "progress"]).default("text"),
})

const operationBatchSchema = protocolHeaderSchema.extend({
  type: z.literal("operation_batch"),
  operations: z.array(z.record(z.string(), z.unknown())),
  snapshot: documentSnapshotSchema.optional(),
})

const questionSchema = protocolHeaderSchema.extend({
  type: z.literal("question"),
  questionId: z.string().min(1),
  question: z.string().min(1),
  options: z.array(z.string()).optional(),
  resumeToken: z.string().min(1).optional(),
})

const compileRequestedSchema = protocolHeaderSchema.extend({
  type: z.literal("compile_requested"),
  resumeToken: z.string().min(1),
  attempt: z.number().int().positive(),
  snapshot: documentSnapshotSchema.optional(),
})

const continuationAvailableSchema = protocolHeaderSchema.extend({
  type: z.literal("continuation_available"),
  resumeToken: z.string().min(1),
  reason: z.enum(["step_limit", "timeout"]),
  expiresAt: z.number().int().positive(),
  snapshot: documentSnapshotSchema.optional(),
})

const terminalSnapshotSchema = z.object({
  baseDigest: z.string().regex(/^[0-9a-f]{8}$/i).optional(),
  documentDigest: z.string().regex(/^[0-9a-f]{8}$/i).optional(),
  documentRevision: z.number().int().nonnegative().optional(),
  documentCloudVersion: z.number().int().nonnegative().optional(),
}).strict()

export const agentEventSchema = z.discriminatedUnion("type", [
  protocolHeaderSchema.extend({
    type: z.literal("turn_started"),
    acceptedAt: z.number().int().positive(),
  }),
  assistantDeltaSchema,
  operationBatchSchema,
  questionSchema,
  compileRequestedSchema,
  continuationAvailableSchema,
  protocolHeaderSchema.extend({
    type: z.literal("warning"),
    code: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean().default(false),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("heartbeat"),
  }),
  protocolHeaderSchema.extend({
    type: z.literal("turn_finished"),
    outcome: z.enum(["completed", "waiting_user", "waiting_compile", "waiting_continue"]),
    message: z.string().optional(),
    snapshot: terminalSnapshotSchema.optional(),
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
    snapshot: terminalSnapshotSchema.optional(),
  }),
])
export type AgentEvent = z.infer<typeof agentEventSchema>

const requestBaseSchema = z.object({
  protocolVersion: z.literal(AGENT_PROTOCOL_VERSION),
  sessionId: z.string().min(1).optional(),
  draftId: z.string().min(1),
  turnId: z.string().min(1),
  requestHash: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
  documentRevision: z.number().int().nonnegative().optional(),
  documentCloudVersion: z.number().int().nonnegative().optional(),
  documentDigest: z.string().regex(/^[0-9a-f]{8}$/i).optional(),
  /** V2 document state sent for the turn base. It is validated again by the
   * server's document schema before being used or persisted. */
  content: z.array(z.unknown()).max(500).optional(),
  title: z.string().max(500).optional(),
  publishing: z.record(z.string(), z.unknown()).optional(),
  variables: z.array(z.unknown()).max(500).optional(),
  modelPreference: z.string().max(100).optional(),
  reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]).optional(),
}).strict()

export const agentRequestSchema = z.discriminatedUnion("type", [
  requestBaseSchema.extend({
    type: z.literal("user_message"),
    message: z.string().min(1).max(100_000),
    attachments: z.array(z.object({
      filename: z.string().max(500).optional(),
      url: z.string().min(1),
      contentType: z.string().min(1),
    })).max(20).default([]),
  }),
  requestBaseSchema.extend({
    type: z.literal("answer"),
    questionId: z.string().min(1),
    answer: z.string().min(1).max(100_000),
    resumeToken: z.string().min(1),
  }),
  requestBaseSchema.extend({
    type: z.literal("continue"),
    resumeToken: z.string().min(1),
  }),
  requestBaseSchema.extend({
    type: z.literal("compile_result"),
    resumeToken: z.string().min(1),
    ok: z.boolean(),
    diagnostics: z.array(z.string().max(10_000)).max(100).default([]),
  }),
])
export type AgentRequest = z.infer<typeof agentRequestSchema>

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

/** Create a protocol event with a monotonic per-turn sequence number. */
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

/**
 * Deterministic fallback IDs let old sessions be reconciled by ID while they
 * are lazily upgraded. This is deliberately not a security hash; it only
 * needs to be stable for the same legacy array entry.
 */
function stableHash(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

function stableJson(value: unknown): string {
  if (value === undefined) return "null"
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`).join(",")}}`
}

export interface StableAgentMessage {
  id: string
  turnId?: string
  createdAt?: number
  role: "user" | "assistant" | "tool"
  content: string | Record<string, unknown>[]
}

export function normalizeAgentMessages(value: unknown): StableAgentMessage[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw, index) => {
    if (!raw || typeof raw !== "object") return []
    const candidate = raw as Record<string, unknown>
    if (candidate.role !== "user" && candidate.role !== "assistant" && candidate.role !== "tool") return []
    const content = typeof candidate.content === "string"
      ? candidate.content
      : Array.isArray(candidate.content)
        ? candidate.content.filter((part): part is Record<string, unknown> => !!part && typeof part === "object" && (part as { type?: unknown }).type !== "reasoning")
        : []
    const id = typeof candidate.id === "string" && candidate.id.length > 0
      ? candidate.id
      : `legacy-message-${index}-${stableHash(`${candidate.role}:${stableJson(content)}`)}`
    const turnId = typeof candidate.turnId === "string" && candidate.turnId.length > 0 ? candidate.turnId : undefined
    const createdAt = typeof candidate.createdAt === "number" && Number.isFinite(candidate.createdAt) ? candidate.createdAt : undefined
    return [{ id, ...(turnId ? { turnId } : {}), ...(createdAt !== undefined ? { createdAt } : {}), role: candidate.role, content }]
  })
}

export async function hashAgentRequest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stableJson(value))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}
