export type Permission = "owner" | "edit" | "comment" | "view" | "none"

interface AccessResult {
  access: Permission
  shareId?: string
}

export async function checkDraftAccess(
  db: D1Database,
  draftId: string,
  userId: string
): Promise<AccessResult> {
  const draft = await db.prepare(
    "SELECT user_id FROM drafts WHERE id = ?"
  ).bind(draftId).first<{ user_id: string }>()

  if (!draft) return { access: "none" }
  if (draft.user_id === userId) return { access: "owner" }

  const share = await db.prepare(
    `SELECT permission, id FROM draft_shares
     WHERE draft_id = ? AND shared_with_user_id = ?
     AND (expires_at IS NULL OR expires_at > unixepoch())`
  ).bind(draftId, userId).first<{ permission: string; id: string }>()

  if (share) return { access: share.permission as Permission, shareId: share.id }

  return { access: "none" }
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
