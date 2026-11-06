import type { User } from "../utils/auth"
import type { AgentActor } from "../auth/agent-service"

export type DocumentRole = "owner" | "editor" | "viewer"
export type MemberRole = Exclude<DocumentRole, "owner">

const RANK: Record<DocumentRole, number> = { viewer: 1, editor: 2, owner: 3 }

export function roleAtLeast(role: DocumentRole, minimum: DocumentRole): boolean {
  return RANK[role] >= RANK[minimum]
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export interface DocumentAccess {
  ownerId: string
  role: DocumentRole
  /** In the owner's trash. Only the owner still has access then. */
  trashed: boolean
}

type SessionUser = { user: User; actor?: AgentActor }

/**
 * The caller's role on a V2 document, or null when they may not see it.
 * Members are matched by account, or by their (Google-verified) email for an
 * invite sent before they had an account; that invite is then bound to the
 * account so a later email change keeps access with the person.
 * Agent tokens only ever get owner access: sharing is between people.
 */
export async function documentAccess(db: D1Database, draftId: string, sessionUser: SessionUser): Promise<DocumentAccess | null> {
  const draft = await db.prepare("SELECT user_id, trashed_at FROM drafts WHERE id = ? AND document_version = 2")
    .bind(draftId).first<{ user_id: string; trashed_at: number | null }>()
  if (!draft) return null
  const user = sessionUser.user
  if (draft.user_id === user.id) return { ownerId: draft.user_id, role: "owner", trashed: Boolean(draft.trashed_at) }
  if (draft.trashed_at) return null
  if (sessionUser.actor?.type === "agent") return null
  const email = normalizeEmail(user.email ?? "")
  const member = await db.prepare(
    `SELECT email, user_id, role FROM document_members
     WHERE draft_id = ? AND (user_id = ? OR (user_id IS NULL AND email = ?))
     ORDER BY user_id IS NULL LIMIT 1`,
  ).bind(draftId, user.id, email).first<{ email: string; user_id: string | null; role: MemberRole }>()
  if (!member) return null
  if (member.user_id === null) {
    await db.prepare("UPDATE document_members SET user_id = ?, updated_at = ? WHERE draft_id = ? AND email = ? AND user_id IS NULL")
      .bind(user.id, Date.now(), draftId, member.email).run()
  }
  return { ownerId: draft.user_id, role: member.role, trashed: false }
}

/**
 * The session a member's request runs as once their role is checked: the
 * document's owner, since documents, versions and receipts live in the
 * owner's namespace. The actor still names the member, so the change feed
 * records who made the change.
 */
export function asOwner(sessionUser: SessionUser, ownerId: string): SessionUser {
  if (ownerId === sessionUser.user.id) return sessionUser
  return {
    user: { ...sessionUser.user, id: ownerId },
    actor: { type: "user", userId: sessionUser.user.id, name: sessionUser.user.name ?? sessionUser.user.email },
  }
}
