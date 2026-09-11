import {
  agentQueuedSubmissionStatusSchema,
  agentReasoningEffortSchema,
  agentTurnStatusSchema,
  agentTurnSteerStatusSchema,
  canonicalAttachmentSchema,
  type CanonicalAttachment,
  type QueuedSubmission,
  type TurnSteer,
} from "../../../../src/contracts/agent/protocol"
import type { AgentTurnRecordV3, SessionV3Record } from "./domain"

export type AgentDbRow = Readonly<Record<string, unknown>>

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function numberValue(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : undefined
  return number !== undefined && Number.isFinite(number) ? number : undefined
}

function parseAttachments(value: unknown): CanonicalAttachment[] {
  let parsed: unknown = value
  if (typeof value === "string" && value) {
    try {
      parsed = JSON.parse(value)
    } catch {
      return []
    }
  }
  const result = canonicalAttachmentSchema.array().safeParse(parsed)
  return result.success ? result.data : []
}

function parseObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "string" || !value) return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

export function mapAgentTurnRowV3(row: AgentDbRow): AgentTurnRecordV3 {
  const statusResult = agentTurnStatusSchema.safeParse(row.status)
  const resumeKind = row.resume_kind === "answer" || row.resume_kind === "compile_result" || row.resume_kind === "continue"
    ? row.resume_kind
    : undefined
  const leaseExpiresAt = numberValue(row.lease_expires_at)
  const cancelRequestedAt = numberValue(row.cancel_requested_at)
  const acknowledgedAt = numberValue(row.acknowledged_at)
  const resumePayload = parseObject(row.resume_payload)
  return {
    userId: String(row.user_id),
    turnId: String(row.turn_id),
    sessionId: String(row.session_id),
    draftId: String(row.draft_id),
    status: statusResult.success ? statusResult.data : "failed",
    inputHash: String(row.input_hash ?? ""),
    baseDraftVersion: numberValue(row.base_draft_version) ?? 0,
    baseDraftDigest: String(row.base_draft_digest ?? ""),
    ...(stringValue(row.r2_checkpoint_key) ? { r2CheckpointKey: String(row.r2_checkpoint_key) } : {}),
    ...(numberValue(row.checkpoint_version) !== undefined ? { checkpointVersion: numberValue(row.checkpoint_version) } : {}),
    ...(stringValue(row.checkpoint_digest) ? { checkpointDigest: String(row.checkpoint_digest) } : {}),
    ...(stringValue(row.lease_id) ? { leaseId: String(row.lease_id) } : {}),
    ...(leaseExpiresAt !== undefined ? { leaseExpiresAt: leaseExpiresAt * 1000 } : {}),
    ...(stringValue(row.resume_token) ? { resumeToken: String(row.resume_token) } : {}),
    ...(resumeKind ? { resumeKind } : {}),
    ...(resumePayload ? { resumePayload } : {}),
    lastEventId: numberValue(row.last_event_id) ?? 0,
    cancelRequested: row.cancel_requested === 1 || row.cancel_requested === true,
    ...(cancelRequestedAt !== undefined ? { cancelRequestedAt: cancelRequestedAt * 1000 } : {}),
    ...(stringValue(row.error_code) ? { errorCode: String(row.error_code) } : {}),
    ...(stringValue(row.error_message) ? { errorMessage: String(row.error_message) } : {}),
    ...(acknowledgedAt !== undefined ? { acknowledgedAt: acknowledgedAt * 1000 } : {}),
    ...(stringValue(row.source_queue_id) ? { sourceQueueId: String(row.source_queue_id) } : {}),
    ...(stringValue(row.model_preference) ? { modelPreference: String(row.model_preference) } : {}),
    ...(stringValue(row.reasoning_effort) ? { reasoningEffort: String(row.reasoning_effort) } : {}),
    ...(stringValue(row.user_prompt) ? { userPrompt: String(row.user_prompt) } : {}),
    ...(stringValue(row.attachments) ? { attachments: String(row.attachments) } : {}),
    createdAt: (numberValue(row.created_at) ?? 0) * 1000,
    updatedAt: (numberValue(row.updated_at) ?? 0) * 1000,
  }
}

export function mapSessionRowV3(row: AgentDbRow): SessionV3Record {
  return {
    userId: String(row.user_id),
    id: String(row.id),
    draftId: String(row.draft_id),
    conversationTitle: String(row.conversation_title || "Untitled Chat"),
    activeTurnId: stringValue(row.active_turn_id),
    providerContextRef: stringValue(row.provider_context_ref),
    createdAt: (numberValue(row.created_at) ?? 0) * 1000,
    updatedAt: (numberValue(row.updated_at) ?? 0) * 1000,
  }
}

export function mapQueuedSubmissionRow(row: AgentDbRow): QueuedSubmission {
  const status = agentQueuedSubmissionStatusSchema.safeParse(row.status)
  const reasoningEffort = agentReasoningEffortSchema.safeParse(row.reasoning_effort)
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    clientMessageId: String(row.client_message_id),
    message: String(row.message ?? ""),
    attachments: parseAttachments(row.attachments),
    ...(stringValue(row.model_preference) ? { modelPreference: String(row.model_preference) } : {}),
    ...(reasoningEffort.success ? { reasoningEffort: reasoningEffort.data } : {}),
    position: Math.max(0, numberValue(row.position) ?? 0),
    status: status.success ? status.data : "pending",
    ...(stringValue(row.promoted_turn_id) ? { promotedTurnId: String(row.promoted_turn_id) } : {}),
    createdAt: (numberValue(row.created_at) ?? 0) * 1000,
    updatedAt: (numberValue(row.updated_at) ?? 0) * 1000,
  }
}

export function mapTurnSteerRow(row: AgentDbRow): TurnSteer {
  const status = agentTurnSteerStatusSchema.safeParse(row.status)
  const claimedAt = numberValue(row.claimed_at)
  const appliedAt = numberValue(row.applied_at)
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    targetTurnId: String(row.target_turn_id),
    clientMessageId: String(row.client_message_id),
    input: String(row.input ?? ""),
    attachments: parseAttachments(row.attachments),
    status: status.success ? status.data : "accepted",
    ...(stringValue(row.error) ? { error: String(row.error) } : {}),
    ...(claimedAt !== undefined ? { claimedAt: claimedAt * 1000 } : {}),
    ...(appliedAt !== undefined ? { appliedAt: appliedAt * 1000 } : {}),
    createdAt: (numberValue(row.created_at) ?? 0) * 1000,
    updatedAt: (numberValue(row.updated_at) ?? 0) * 1000,
  }
}
