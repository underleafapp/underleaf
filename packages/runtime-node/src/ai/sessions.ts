import { z } from "zod"
import type { AiServicePort } from "@underleaf/application-core/runtime-workflows"
import { AI_SESSION_EXPORT_MESSAGE_SCHEMA, AI_SESSION_EXPORT_RESULT_SCHEMA } from "@underleaf/application-core/runtime-workflows"
import { agentScopeSchema } from "@underleaf/contracts/auth/agent"
import { agentSessionPayloadSchema } from "@underleaf/contracts/agent/protocol"
import { digest } from "@underleaf/document-core/digest"
import { RuntimeError } from "../errors"
import type { AuthService } from "../auth/service"
import { AI_REQUIRED_SCOPES, sessionMessages, sessionSummary } from "./protocol"

const sessionListSchema = z.array(z.object({ id: z.string().min(1), title: z.string().optional(), updatedAt: z.number().finite(), draftId: z.string().optional() }).passthrough()).max(1000)
const sessionSchema = agentSessionPayloadSchema.extend({ id: z.string().min(1), updatedAt: z.number().optional() })
const cancelSchema = z.object({ ok: z.literal(true), turn: z.object({ status: z.string() }).passthrough() }).passthrough()
const steerSchema = z.object({
  ok: z.literal(true),
  steer: z.object({
    id: z.string(),
    clientMessageId: z.string(),
    targetTurnId: z.string(),
    input: z.string(),
    status: z.string(),
  }).passthrough(),
}).passthrough()

function encoded(value: string): string { return encodeURIComponent(value) }

export class AiSessionService implements Pick<AiServicePort, "listSessions" | "readSession" | "exportSession" | "steer" | "cancel"> {
  constructor(private readonly auth: AuthService) {}

  protected async credential(profile: string, signal?: AbortSignal) {
    await this.auth.access(profile, signal)
    const credential = await this.auth.credentials.get(profile)
    if (!credential) throw new RuntimeError("AUTH_REQUIRED", "Sign in before running Underleaf AI.")
    const scopes = credential.scope.split(/\s+/).filter(Boolean)
      .map(scope => agentScopeSchema.safeParse(scope))
      .filter(result => result.success)
      .map(result => result.data)
    if (!AI_REQUIRED_SCOPES.every(scope => scopes.includes(scope))) {
      throw new RuntimeError("FORBIDDEN", `Underleaf AI needs these grant scopes: ${AI_REQUIRED_SCOPES.join(", ")}.`)
    }
    return credential
  }

  async listSessions(request: Parameters<AiServicePort["listSessions"]>[0], signal?: AbortSignal) {
    await this.credential(request.profile, signal)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a session page size from 1 to 100.")
    const offset = cursorOffset(request.cursor)
    const query = new URLSearchParams({ limit: String(request.limit), offset: String(offset) })
    const sessions = await this.auth.request(request.profile, `/api/sessions?${query}`, sessionListSchema, { signal })
    const nextOffset = offset + sessions.length
    const truncated = sessions.length === request.limit
    return { sessions: sessions.map(session => sessionSummary(session)), truncated, ...(truncated ? { nextCursor: `offset:${nextOffset}` } : {}) }
  }

  async readSession(request: Parameters<AiServicePort["readSession"]>[0], signal?: AbortSignal) {
    await this.credential(request.profile, signal)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a message page size from 1 to 100.")
    const raw = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    const session = sessionSummary(raw)
    const messages = sessionMessages(raw)
    const offset = cursorOffset(request.cursor)
    if (offset > messages.length) throw new RuntimeError("INVALID_INPUT", "The session message cursor is outside the available transcript.")
    const page = messages.slice(offset, offset + request.limit)
    const truncated = offset + page.length < messages.length
    return { session, messages: page, truncated, ...(truncated ? { nextCursor: `offset:${offset + page.length}` } : {}) }
  }

  async exportSession(request: Parameters<AiServicePort["exportSession"]>[0], signal?: AbortSignal) {
    await this.credential(request.profile, signal)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) {
      throw new RuntimeError("INVALID_INPUT", "Choose an AI session export page size from 1 to 100.")
    }
    if (!Number.isSafeInteger(request.maxBytes) || request.maxBytes < 1_024 || request.maxBytes > 1_000_000) {
      throw new RuntimeError("INVALID_INPUT", "AI session exports must be between 1 KB and 1 MB per page.")
    }
    const raw = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    const allMessages = AI_SESSION_EXPORT_MESSAGE_SCHEMA.array().parse(sessionMessages(raw))
    const offset = cursorOffset(request.cursor)
    if (offset > allMessages.length) throw new RuntimeError("INVALID_INPUT", "The AI session export cursor is outside the available transcript.")

    const messages = allMessages.slice(offset, offset + request.limit)
    const session = sessionSummary(raw)
    const base = {
      format: "underleaf-ai-session" as const,
      schemaVersion: 1 as const,
      session,
      pagination: {
        offset,
        limit: request.limit,
        totalMessages: allMessages.length,
        hasMore: false,
      },
    }
    while (messages.length > 0) {
      const hasMore = offset + messages.length < allMessages.length
      const candidate = AI_SESSION_EXPORT_RESULT_SCHEMA.parse({
        ...base,
        messages,
        pagination: {
          ...base.pagination,
          hasMore,
          ...(hasMore ? { nextCursor: `offset:${offset + messages.length}` } : {}),
        },
      })
      if (new TextEncoder().encode(JSON.stringify(candidate)).byteLength <= request.maxBytes) return candidate
      messages.pop()
    }
    if (offset < allMessages.length) {
      throw new RuntimeError("INVALID_INPUT", "A single AI session message exceeds the requested export byte limit.")
    }
    const empty = AI_SESSION_EXPORT_RESULT_SCHEMA.parse({ ...base, messages: [] })
    if (new TextEncoder().encode(JSON.stringify(empty)).byteLength > request.maxBytes) {
      throw new RuntimeError("INVALID_INPUT", "The AI session metadata exceeds the requested export byte limit.")
    }
    return empty
  }

  async steer(request: Parameters<AiServicePort["steer"]>[0], _actor: Parameters<AiServicePort["steer"]>[1], signal?: AbortSignal) {
    await this.credential(request.profile, signal)
    if (!request.message.trim() || request.message.length > 100_000) throw new RuntimeError("INVALID_INPUT", "Steering messages must contain between 1 and 100,000 characters.")
    const session = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    if (!session.activeTurnId) throw new RuntimeError("BUSY", "This AI session has no active turn to steer.")
    const message = request.message.trim()
    const clientMessageId = `native-${(await digest({ sessionId: request.sessionId, operationId: request.operationId })).slice(0, 40)}`
    const accepted = await this.auth.request(request.profile, `/api/agent/${encoded(request.sessionId)}/turns/${encoded(session.activeTurnId)}/steer`, steerSchema, {
      method: "POST", body: { clientMessageId, input: message }, signal,
    })
    if (accepted.steer.clientMessageId !== clientMessageId || accepted.steer.targetTurnId !== session.activeTurnId) {
      throw new RuntimeError("OPERATION_ID_REUSED", "This steering operation ID already belongs to another AI turn.")
    }
    if (accepted.steer.input !== message) {
      throw new RuntimeError("OPERATION_ID_REUSED", "This steering operation ID was already used with a different message.")
    }
    const updated = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    return sessionSummary(updated)
  }

  async cancel(request: Parameters<AiServicePort["cancel"]>[0], signal?: AbortSignal) {
    await this.credential(request.profile, signal)
    const session = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    if (session.activeTurnId && session.activeTurnStatus && !["completed", "failed", "cancelled"].includes(session.activeTurnStatus)) {
      await this.auth.request(request.profile, `/api/agent/${encoded(request.sessionId)}/turns/${encoded(session.activeTurnId)}/cancel`, cancelSchema, { method: "POST", signal })
    }
    const updated = await this.auth.request(request.profile, `/api/sessions/${encoded(request.sessionId)}`, sessionSchema, { signal })
    return sessionSummary(updated)
  }
}

function cursorOffset(cursor: string | undefined): number {
  if (cursor === undefined) return 0
  const match = /^offset:(\d{1,8})$/.exec(cursor)
  if (!match) throw new RuntimeError("INVALID_INPUT", "The AI session cursor is invalid. Restart the list.")
  return Number(match[1])
}
