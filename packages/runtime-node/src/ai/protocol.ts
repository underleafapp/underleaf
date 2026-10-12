import {
  AI_TURN_SUMMARY_SCHEMA,
  type AiTurnMessage,
  type AiTurnSummary,
} from "@underleaf/application-core/runtime-workflows"
import {
  agentSessionPayloadSchema,
  agentTurnRecoveryPayloadSchema,
  computeAgentDocumentDigest,
  type AgentTurnRecoveryPayload,
} from "@underleaf/contracts/agent/protocol"
import type { AgentScope } from "@underleaf/contracts/auth/agent"
import type { AiSessionSummary } from "@underleaf/application-core/runtime-workflows"
import type { RuntimeJsonValue } from "@underleaf/application-core/runtime-workflows"
import { RuntimeError } from "../errors"
import type { StoredAiTurn } from "./store"

export const AI_REQUIRED_SCOPES: readonly AgentScope[] = ["documents:read", "documents:write", "ai:execute"]

export function parseRecovery(value: unknown): AgentTurnRecoveryPayload {
  const parsed = agentTurnRecoveryPayloadSchema.safeParse(value)
  if (!parsed.success) throw new RuntimeError("INTERNAL", "Underleaf returned invalid AI turn recovery data.", { details: { issues: parsed.error.issues } })
  return parsed.data
}

function toIsoTimestamp(seconds: number): string {
  const time = seconds < 100_000_000_000 ? seconds * 1000 : seconds
  const date = new Date(time)
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString()
}

export function recoveryMessages(value: AgentTurnRecoveryPayload): AiTurnMessage[] {
  return value.messages.map(message => ({
    id: message.id,
    turnId: message.turnId,
    sequence: Math.max(1, message.sequence),
    role: message.role,
    displayKind: message.displayKind,
    content: message.content.slice(0, 100_000),
    createdAt: toIsoTimestamp(message.createdAt),
  }))
}

export function sessionMessages(value: unknown): readonly RuntimeJsonValue[] {
  const parsed = agentSessionPayloadSchema.safeParse(value)
  if (!parsed.success) throw new RuntimeError("INTERNAL", "Underleaf returned invalid AI session data.", { details: { issues: parsed.error.issues } })
  return parsed.data.messages.map(message => ({
    id: message.id,
    turnId: message.turnId,
    sequence: message.sequence,
    role: message.role,
    displayKind: message.displayKind,
    content: message.content.slice(0, 100_000),
    createdAt: toIsoTimestamp(message.createdAt),
  }))
}

export function sessionSummary(value: { id?: string; title?: string; conversationTitle?: string; updatedAt?: number; activeTurnStatus?: string }): AiSessionSummary {
  if (!value.id) throw new RuntimeError("INTERNAL", "Underleaf returned a session without an identity.")
  const updatedAt = value.updatedAt ?? Date.now()
  const status = value.activeTurnStatus ?? "idle"
  const accepted = ["idle", "queued", "running", "waiting_user", "waiting_compile", "waiting_continue", "completed", "failed", "cancelled"]
  if (!accepted.includes(status)) throw new RuntimeError("INTERNAL", "Underleaf returned an unknown AI session status.")
  return {
    sessionId: value.id,
    title: (value.conversationTitle ?? value.title ?? "Untitled Session").slice(0, 200),
    updatedAt: toIsoTimestamp(updatedAt),
    status: status as AiSessionSummary["status"],
  }
}

export function turnSummary(record: StoredAiTurn, recovery: AgentTurnRecoveryPayload, now: () => number, resumeHandle?: string): AiTurnSummary {
  const messages = recoveryMessages(recovery)
  const first = messages[0]?.createdAt ?? record.createdAt
  const last = messages.at(-1)?.createdAt ?? new Date(now()).toISOString()
  if (recovery.resumeState?.kind === "answer" && !recovery.resumeState.questionId) {
    throw new RuntimeError("INTERNAL", "Underleaf returned an answer challenge without a question identity.")
  }
  const resume = recovery.resumeState && resumeHandle
    ? recovery.resumeState.kind === "answer"
      ? {
          handle: resumeHandle,
          kind: "answer" as const,
          questionId: recovery.resumeState.questionId!,
          ...(recovery.resumeState.question ? { question: recovery.resumeState.question.slice(0, 10_000) } : {}),
          ...(recovery.resumeState.options ? { options: recovery.resumeState.options.slice(0, 100).map(option => option.slice(0, 1000)) } : {}),
          ...(recovery.resumeState.attempt !== undefined ? { attempt: recovery.resumeState.attempt } : {}),
        }
      : { handle: resumeHandle, kind: recovery.resumeState.kind }
    : undefined
  const snapshot = {
    baseDraftVersion: recovery.snapshotMetadata.baseDraftVersion,
    baseDraftDigest: recovery.snapshotMetadata.baseDraftDigest,
    ...(recovery.snapshotMetadata.checkpointVersion !== undefined ? { checkpointVersion: recovery.snapshotMetadata.checkpointVersion } : {}),
    ...(recovery.snapshotMetadata.checkpointDigest ? { checkpointDigest: recovery.snapshotMetadata.checkpointDigest } : {}),
    staged: recovery.stagedSnapshot !== null,
    acknowledged: recovery.acknowledged,
  }
  const summary = AI_TURN_SUMMARY_SCHEMA.safeParse({
    sessionId: recovery.sessionId,
    turnId: recovery.turnId,
    status: recovery.status,
    createdAt: first,
    updatedAt: last,
    canCancel: ["queued", "running", "waiting_user", "waiting_compile", "waiting_continue"].includes(recovery.status),
    ...(messages.at(-1)?.role === "assistant" ? { summary: messages.at(-1)!.content.slice(0, 2000) } : {}),
    ...(resume ? { resume } : {}),
    snapshot,
    ...(recovery.error ? { error: { code: recovery.error.code.slice(0, 128), message: recovery.error.message.slice(0, 2000) } } : {}),
  })
  if (!summary.success) throw new RuntimeError("INTERNAL", "AI turn state did not match the runtime contract.", { details: { issues: summary.error.issues } })
  return summary.data
}

export function baseDigest(document: { content: unknown; title: string; publishing: Record<string, unknown>; variables: readonly { key: string; value: string }[] }): string {
  return computeAgentDocumentDigest(document)
}

export function stagedState(recovery: AgentTurnRecoveryPayload, documentId: string) {
  const staged = recovery.stagedSnapshot
  if (!staged) throw new RuntimeError("BUSY", "This AI turn has no staged document snapshot yet.", { retryable: true })
  if (staged.id && staged.id !== documentId) throw new RuntimeError("DOCUMENT_INVALID", "The staged AI snapshot belongs to a different document.")
  return {
    title: staged.title,
    content: staged.content,
    publishing: staged.publishing,
    variables: staged.variables,
  }
}
