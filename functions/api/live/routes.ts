import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { z } from "zod"
import type { User } from "../utils/auth"
import type { AgentActor } from "../auth/agent-service"
import type { ApiEnv } from "../types/environment"
import { decodePathSegment, parseJsonBody } from "../utils/request"
import { getCorsHeaders, json, problem } from "../utils/response"
import { ROOM_HEADERS } from "./document-room"

export type LiveEnv = ApiEnv & { DOCUMENT_ROOMS?: DurableObjectNamespace; FRONTEND_URL?: string }
type SessionUser = { user: User; actor?: AgentActor }

const MAX_SESSION_BODY_BYTES = 8_000_000

export function documentRoomStub(env: LiveEnv, name: string): DurableObjectStub | null {
  return env.DOCUMENT_ROOMS ? env.DOCUMENT_ROOMS.get(env.DOCUMENT_ROOMS.idFromName(name)) : null
}

function roomRequest(request: Request, path: string, userId: string, extra: Record<string, string> = {}, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers ?? request.headers)
  headers.set(ROOM_HEADERS.userId, userId)
  for (const [key, value] of Object.entries(extra)) headers.set(key, value)
  return new Request(`https://room.internal${path}`, { method: init.method ?? request.method, headers, body: init.body ?? null })
}

function unavailable(request: Request): Response {
  return problem("Live editing is unavailable", 503, "LIVE_UNAVAILABLE", getCorsHeaders(request.headers.get("Origin")))
}

/** GET /api/live/documents/:id — WebSocket into the document's room. */
export async function handleLiveDocumentConnect(request: Request, env: LiveEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED")
  const documentId = rawId ? decodePathSegment(rawId) : null
  if (!documentId) return problem("Invalid document id", 400, "INVALID_DOCUMENT_ID")
  const owner = await env.DB.prepare("SELECT user_id FROM drafts WHERE id = ? AND document_version = 2 AND trashed_at IS NULL")
    .bind(documentId).first<{ user_id: string }>()
  if (!owner || owner.user_id !== sessionUser.user.id) return problem("Document not found", 404, "DOCUMENT_NOT_FOUND")
  const stub = documentRoomStub(env, `doc:${documentId}`)
  if (!stub) return unavailable(request)
  const identity = JSON.stringify({ kind: "document", ownerId: owner.user_id, documentId })
  return stub.fetch(roomRequest(request, "/connect", sessionUser.user.id, { [ROOM_HEADERS.identity]: identity }))
}

/**
 * Forward an agent operation for a cloud document to its room, the single
 * writer. Returns null when the direct path should handle it instead: no
 * rooms deployed, a document the caller doesn't own (the direct path reports
 * it as not found), or a room that can't be reached. The direct path is safe
 * then: receipts make retries idempotent, and a room merges stored versions
 * it didn't write when it next loads.
 */
export async function applyThroughRoom(env: LiveEnv, userId: string, documentId: string, envelope: unknown, actor: unknown): Promise<unknown | null> {
  const stub = documentRoomStub(env, `doc:${documentId}`)
  if (!stub) return null
  const owner = await env.DB.prepare("SELECT user_id FROM drafts WHERE id = ? AND document_version = 2 AND trashed_at IS NULL")
    .bind(documentId).first<{ user_id: string }>()
  if (!owner || owner.user_id !== userId) return null
  const identity = JSON.stringify({ kind: "document", ownerId: userId, documentId })
  try {
    const response = await stub.fetch(new Request("https://room.internal/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json", [ROOM_HEADERS.userId]: userId, [ROOM_HEADERS.identity]: identity },
      body: JSON.stringify({ envelope, actor }),
    }))
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

/** POST /api/live/sessions — start a room for a local file, seeded with its document. */
export async function handleLiveSessionStart(request: Request, env: LiveEnv, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED")
  const parsed = await parseJsonBody(request, z.object({ document: UNDERLEAF_DOCUMENT_SCHEMA }).strict(), MAX_SESSION_BODY_BYTES, cors)
  if (!parsed.ok) return parsed.response
  const sessionId = crypto.randomUUID()
  const stub = documentRoomStub(env, `session:${sessionId}`)
  if (!stub) return unavailable(request)
  const response = await stub.fetch(new Request("https://room.internal/session", {
    method: "POST",
    headers: { "Content-Type": "application/json", [ROOM_HEADERS.userId]: sessionUser.user.id },
    body: JSON.stringify({ sessionId, document: parsed.data.document }),
  }))
  if (!response.ok) return problem("The live session could not be started", 502, "LIVE_UNAVAILABLE")
  const origin = env.FRONTEND_URL ?? new URL(request.url).origin
  return json({ sessionId, url: new URL(`/live/${sessionId}`, origin).toString() }, 201, cors)
}

function sessionStub(env: LiveEnv, rawId: string | undefined): { stub: DurableObjectStub; sessionId: string } | null {
  const sessionId = rawId ? decodePathSegment(rawId) : null
  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return null
  const stub = documentRoomStub(env, `session:${sessionId}`)
  return stub ? { stub, sessionId } : null
}

/** GET /api/live/sessions/:id — the session's current document, to hydrate an editor. */
export async function handleLiveSessionDocument(request: Request, env: LiveEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED")
  const session = sessionStub(env, rawId)
  if (!session) return env.DOCUMENT_ROOMS ? problem("Session not found", 404, "SESSION_NOT_FOUND") : unavailable(request)
  return session.stub.fetch(roomRequest(request, "/document", sessionUser.user.id, {}, { method: "GET" }))
}

/** GET /api/live/sessions/:id/connect — WebSocket for an editor, or `?peer=bridge` for the file bridge. */
export async function handleLiveSessionConnect(request: Request, env: LiveEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED")
  const session = sessionStub(env, rawId)
  if (!session) return env.DOCUMENT_ROOMS ? problem("Session not found", 404, "SESSION_NOT_FOUND") : unavailable(request)
  const peer = new URL(request.url).searchParams.get("peer") === "bridge" ? "bridge" : "person"
  return session.stub.fetch(roomRequest(request, "/connect", sessionUser.user.id, { [ROOM_HEADERS.peerKind]: peer }))
}

/** DELETE /api/live/sessions/:id — end a session; the file stays the stored copy. */
export async function handleLiveSessionEnd(request: Request, env: LiveEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED")
  const session = sessionStub(env, rawId)
  if (!session) return problem("Session not found", 404, "SESSION_NOT_FOUND")
  return session.stub.fetch(roomRequest(request, "/end", sessionUser.user.id, {}, { method: "POST" }))
}
