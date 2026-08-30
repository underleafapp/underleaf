function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export async function requireDraftAccess(
  db: D1Database,
  draftId: string,
  userId: string,
  minPermission: string,
  fallbackUserId?: string
): Promise<{ allowed: boolean; access: string; ownerId?: string }> {
  const idsToCheck = [userId]
  if (fallbackUserId && fallbackUserId !== userId) idsToCheck.push(fallbackUserId)

  const draft = await db.prepare(
    "SELECT user_id FROM drafts WHERE id = ?"
  ).bind(draftId).first<{ user_id: string }>()

  if (!draft) return { allowed: false, access: "none" }

  if (idsToCheck.includes(draft.user_id)) {
    return { allowed: true, access: "owner", ownerId: draft.user_id }
  }

  return { allowed: false, access: "none", ownerId: draft.user_id }
}
