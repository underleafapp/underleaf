import { z } from "zod"
import type { User } from "../utils/auth"
import type { AgentActor } from "../auth/agent-service"
import { getCorsHeaders, json, problem } from "../utils/response"
import { decodePathSegment, parseJsonBody } from "../utils/request"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import { asOwner, documentAccess, normalizeEmail, roleAtLeast, type DocumentAccess, type DocumentRole, type MemberRole } from "./access"

type SessionUser = { user: User; actor?: AgentActor }
export type SharingEnv = {
  DB: D1Database
  RATE_LIMITER_DRAFTS?: import("../utils/rate-limit").CloudflareRateLimiter
  DOCUMENT_ROOMS?: DurableObjectNamespace
}

/** A document can be shared with this many people, including pending invites. */
export const MAX_MEMBERS = 50

const roleSchema = z.enum(["editor", "viewer"])
const inviteSchema = z.object({ email: z.string().trim().email().max(254), role: roleSchema }).strict()
const updateSchema = z.object({ email: z.string().trim().email().max(254), role: roleSchema }).strict()

export interface MemberView {
  email: string
  name: string | null
  avatarUrl: string | null
  role: DocumentRole
  /** Invited by email; they have not opened the document yet. */
  pending: boolean
  you: boolean
}

export interface MembersResponse {
  role: DocumentRole
  members: MemberView[]
}

export interface SharedDocumentView {
  id: string
  title: string
  updatedAt: number
  role: MemberRole
  owner: { name: string | null; email: string; avatarUrl: string | null }
}

function documentId(raw: string | undefined): string | null {
  const id = raw ? decodePathSegment(raw) : null
  return id && id.length <= 128 ? id : null
}

async function limited(request: Request, env: SharingEnv, userId: string): Promise<boolean> {
  const { limited } = await isRateLimitedWithBinding(env.DB, userId || request.headers.get("CF-Connecting-IP") || "unknown", 60, 60, "sharing", env.RATE_LIMITER_DRAFTS)
  return limited
}

/**
 * Tell the document's room that someone's access changed, so their open
 * connections are closed. Their editor reconnects with the new role, or
 * finds it no longer has access.
 */
async function revokeRoomAccess(env: SharingEnv, draftId: string, userId: string | null): Promise<void> {
  if (!userId || !env.DOCUMENT_ROOMS) return
  try {
    const stub = env.DOCUMENT_ROOMS.get(env.DOCUMENT_ROOMS.idFromName(`doc:${draftId}`))
    await stub.fetch(new Request("https://room.internal/revoke", { method: "POST", headers: { "x-underleaf-user": userId } }))
  } catch {
    // A room that can't be reached has no connections to close.
  }
}

async function listMembers(db: D1Database, draftId: string, ownerId: string, viewerId: string): Promise<MemberView[]> {
  const owner = await db.prepare("SELECT email, name, avatar_url FROM users WHERE id = ?")
    .bind(ownerId).first<{ email: string; name: string | null; avatar_url: string | null }>()
  const rows = await db.prepare(
    `SELECT m.email, m.user_id, m.role, u.name, u.avatar_url
     FROM document_members m LEFT JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
     WHERE m.draft_id = ? ORDER BY m.created_at, m.email`,
  ).bind(draftId).all<{ email: string; user_id: string | null; role: MemberRole; name: string | null; avatar_url: string | null }>()
  return [
    { email: owner?.email ?? "", name: owner?.name ?? null, avatarUrl: owner?.avatar_url ?? null, role: "owner", pending: false, you: ownerId === viewerId },
    ...rows.results.map((row) => ({
      email: row.email,
      name: row.name,
      avatarUrl: row.avatar_url,
      role: row.role,
      pending: row.user_id === null,
      you: row.user_id === viewerId,
    })),
  ]
}

/** GET /api/drafts/:id/members — anyone with access sees who else has it. */
export async function handleMembersList(request: Request, env: SharingEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  const draftId = documentId(rawId)
  if (!draftId) return problem("Invalid document id", 400, "INVALID_DOCUMENT_ID", cors)
  const access = await documentAccess(env.DB, draftId, sessionUser)
  if (!access) return problem("Document not found", 404, "DOCUMENT_NOT_FOUND", cors)
  const body: MembersResponse = { role: access.role, members: await listMembers(env.DB, draftId, access.ownerId, sessionUser.user.id) }
  return json(body, 200, cors)
}

/** POST /api/drafts/:id/members — the owner invites someone by email. */
export async function handleMemberInvite(request: Request, env: SharingEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  if (sessionUser.actor?.type === "agent") return problem("Only people can share documents", 403, "FORBIDDEN", cors)
  if (await limited(request, env, sessionUser.user.id)) return problem("Too many requests", 429, "RATE_LIMITED", cors)
  const draftId = documentId(rawId)
  if (!draftId) return problem("Invalid document id", 400, "INVALID_DOCUMENT_ID", cors)
  const access = await documentAccess(env.DB, draftId, sessionUser)
  if (!access) return problem("Document not found", 404, "DOCUMENT_NOT_FOUND", cors)
  if (access.role !== "owner") return problem("Only the owner can share this document", 403, "FORBIDDEN", cors)
  const parsed = await parseJsonBody(request, inviteSchema, 4_000, cors)
  if (!parsed.ok) return parsed.response
  const email = normalizeEmail(parsed.data.email)
  if (email === normalizeEmail(sessionUser.user.email ?? "")) return problem("You already own this document", 400, "INVALID_MEMBER", cors)

  const existing = await env.DB.prepare("SELECT role, user_id FROM document_members WHERE draft_id = ? AND email = ?")
    .bind(draftId, email).first<{ role: MemberRole; user_id: string | null }>()
  if (!existing) {
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM document_members WHERE draft_id = ?").bind(draftId).first<{ count: number }>()
    if ((count?.count ?? 0) >= MAX_MEMBERS) return problem(`A document can be shared with at most ${MAX_MEMBERS} people`, 400, "MEMBER_LIMIT", cors)
  }
  const account = await env.DB.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE AND deleted_at IS NULL")
    .bind(email).first<{ id: string }>()
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO document_members (draft_id, email, user_id, role, invited_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (draft_id, email) DO UPDATE SET role = excluded.role, updated_at = excluded.updated_at,
       user_id = COALESCE(document_members.user_id, excluded.user_id)`,
  ).bind(draftId, email, account?.id ?? null, parsed.data.role, sessionUser.user.id, now, now).run()
  if (existing && existing.role !== parsed.data.role) await revokeRoomAccess(env, draftId, existing.user_id ?? account?.id ?? null)
  const body: MembersResponse = { role: "owner", members: await listMembers(env.DB, draftId, access.ownerId, sessionUser.user.id) }
  return json(body, existing ? 200 : 201, cors)
}

/** PATCH /api/drafts/:id/members — the owner changes someone's role. */
export async function handleMemberUpdate(request: Request, env: SharingEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  if (sessionUser.actor?.type === "agent") return problem("Only people can share documents", 403, "FORBIDDEN", cors)
  const draftId = documentId(rawId)
  if (!draftId) return problem("Invalid document id", 400, "INVALID_DOCUMENT_ID", cors)
  const access = await documentAccess(env.DB, draftId, sessionUser)
  if (!access) return problem("Document not found", 404, "DOCUMENT_NOT_FOUND", cors)
  if (access.role !== "owner") return problem("Only the owner can change access", 403, "FORBIDDEN", cors)
  const parsed = await parseJsonBody(request, updateSchema, 4_000, cors)
  if (!parsed.ok) return parsed.response
  const email = normalizeEmail(parsed.data.email)
  const member = await env.DB.prepare("UPDATE document_members SET role = ?, updated_at = ? WHERE draft_id = ? AND email = ? RETURNING user_id")
    .bind(parsed.data.role, Date.now(), draftId, email).first<{ user_id: string | null }>()
  if (!member) return problem("That person does not have access", 404, "MEMBER_NOT_FOUND", cors)
  await revokeRoomAccess(env, draftId, member.user_id)
  const body: MembersResponse = { role: "owner", members: await listMembers(env.DB, draftId, access.ownerId, sessionUser.user.id) }
  return json(body, 200, cors)
}

/**
 * DELETE /api/drafts/:id/members?email= — the owner removes someone, or a
 * member leaves (their own email).
 */
export async function handleMemberRemove(request: Request, env: SharingEnv, rawId: string | undefined, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  if (sessionUser.actor?.type === "agent") return problem("Only people can share documents", 403, "FORBIDDEN", cors)
  const draftId = documentId(rawId)
  if (!draftId) return problem("Invalid document id", 400, "INVALID_DOCUMENT_ID", cors)
  const rawEmail = new URL(request.url).searchParams.get("email")
  if (!rawEmail) return problem("An email is required", 400, "INVALID_MEMBER", cors)
  const email = normalizeEmail(rawEmail)
  const access = await documentAccess(env.DB, draftId, sessionUser)
  if (!access) return problem("Document not found", 404, "DOCUMENT_NOT_FOUND", cors)
  const target = await env.DB.prepare("SELECT user_id FROM document_members WHERE draft_id = ? AND email = ?")
    .bind(draftId, email).first<{ user_id: string | null }>()
  if (!target) return problem("That person does not have access", 404, "MEMBER_NOT_FOUND", cors)
  const leaving = target.user_id === sessionUser.user.id
  if (access.role !== "owner" && !leaving) return problem("Only the owner can remove people", 403, "FORBIDDEN", cors)
  await env.DB.prepare("DELETE FROM document_members WHERE draft_id = ? AND email = ?").bind(draftId, email).run()
  await revokeRoomAccess(env, draftId, target.user_id)
  if (leaving) return json({ left: true }, 200, cors)
  const body: MembersResponse = { role: "owner", members: await listMembers(env.DB, draftId, access.ownerId, sessionUser.user.id) }
  return json(body, 200, cors)
}

/** GET /api/drafts/shared — documents other people have shared with the caller. */
export async function handleSharedWithMe(request: Request, env: SharingEnv, sessionUser: SessionUser | null): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  if (sessionUser.actor?.type === "agent") return json({ documents: [] }, 200, cors)
  const user = sessionUser.user
  // Bind invites sent to this email before the account existed.
  await env.DB.prepare("UPDATE document_members SET user_id = ?, updated_at = ? WHERE user_id IS NULL AND email = ?")
    .bind(user.id, Date.now(), normalizeEmail(user.email ?? "")).run()
  const rows = await env.DB.prepare(
    `SELECT d.id, d.title, d.updated_at, m.role, o.name AS owner_name, o.email AS owner_email, o.avatar_url AS owner_avatar
     FROM document_members m
     JOIN drafts d ON d.id = m.draft_id AND d.document_version = 2 AND d.trashed_at IS NULL
     JOIN users o ON o.id = d.user_id AND o.deleted_at IS NULL
     WHERE m.user_id = ? AND d.user_id != ?
     ORDER BY d.updated_at DESC LIMIT 200`,
  ).bind(user.id, user.id).all<{ id: string; title: string; updated_at: number; role: MemberRole; owner_name: string | null; owner_email: string; owner_avatar: string | null }>()
  const documents: SharedDocumentView[] = rows.results.map((row) => ({
    id: row.id,
    title: row.title,
    updatedAt: row.updated_at,
    role: row.role,
    owner: { name: row.owner_name, email: row.owner_email, avatarUrl: row.owner_avatar },
  }))
  return json({ documents }, 200, cors)
}

/**
 * Run a draft route as the document's owner when the caller is a member with
 * at least `minimum`. Owners, and callers with no access, pass straight
 * through so the route's own ownership checks and "not found" answers apply.
 */
export function withDocumentRole<Ctx extends { request: Request; sessionUser: SessionUser | null; env: { DB: D1Database } }>(
  minimum: DocumentRole,
  draftIdOf: (context: Ctx) => string | undefined,
  handler: (context: Ctx, access: DocumentAccess | null) => Promise<Response>,
): (context: Ctx) => Promise<Response> {
  return async (context) => {
    const raw = draftIdOf(context)
    const draftId = raw ? decodePathSegment(raw) : null
    const access = context.sessionUser && draftId ? await documentAccess(context.env.DB, draftId, context.sessionUser) : null
    if (!access || access.role === "owner" || !context.sessionUser) return handler(context, access)
    if (!roleAtLeast(access.role, minimum)) {
      return problem("You can view this document but not change it", 403, "READ_ONLY", getCorsHeaders(context.request.headers.get("Origin")))
    }
    return handler({ ...context, sessionUser: asOwner(context.sessionUser, access.ownerId) }, access)
  }
}
