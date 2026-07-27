export type Permission = "owner" | "edit" | "comment" | "view" | "none"

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export async function ensureDraftIndexed(
  db: D1Database,
  bucket: R2Bucket,
  draftId: string,
  ...userIds: string[]
): Promise<string | null> {
  for (const uid of userIds) {
    if (!uid) continue
    const existing = await db.prepare(
      "SELECT user_id FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ user_id: string }>()
    if (existing) return existing.user_id

    const obj = await bucket.get(r2Key(uid, draftId))
    if (obj) {
      const data = await obj.json() as Record<string, unknown>
      const blocks = Array.isArray(data.blocks) ? data.blocks : []
      const now = Date.now()
      await db.prepare(
        `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id`
      ).bind(
        draftId, uid,
        String(data.title ?? "Untitled"), now, blocks.length,
        String(data.selectedId ?? ""),
        JSON.stringify(data.pdfOptions ?? {}),
        data.template ? String(data.template) : null,
        data.agentSessionId ? String(data.agentSessionId) : null,
        now,
      ).run()
      return uid
    }
  }
  return null
}

export async function requireDraftAccess(
  db: D1Database,
  draftId: string,
  userId: string,
  minPermission: Permission,
  fallbackUserId?: string
): Promise<{ allowed: boolean; access: Permission; ownerId?: string }> {
  const idsToCheck = [userId]
  if (fallbackUserId && fallbackUserId !== userId) idsToCheck.push(fallbackUserId)

  const draft = await db.prepare(
    "SELECT user_id FROM drafts WHERE id = ?"
  ).bind(draftId).first<{ user_id: string }>()

  if (!draft) return { allowed: false, access: "none" }

  if (idsToCheck.includes(draft.user_id)) {
    return { allowed: true, access: "owner", ownerId: draft.user_id }
  }

  for (const id of idsToCheck) {
    const share = await db.prepare(
      `SELECT permission FROM draft_shares
       WHERE draft_id = ? AND shared_with_user_id = ?
       AND (expires_at IS NULL OR expires_at > unixepoch())`
    ).bind(draftId, id).first<{ permission: string }>()

    if (share) {
      const permissionOrder: Record<Permission, number> = {
        view: 0, comment: 1, edit: 2, owner: 3, none: -1,
      }
      const allowed = permissionOrder[share.permission as Permission] >= permissionOrder[minPermission]
      return { allowed, access: share.permission as Permission, ownerId: draft.user_id }
    }
  }

  return { allowed: false, access: "none", ownerId: draft.user_id }
}
