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
      let data: Record<string, unknown>
      try {
        const parsed = await obj.json() as unknown
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          continue
        }
        data = parsed as Record<string, unknown>
      } catch {
        continue
      }

      const blocks = Array.isArray(data.blocks) ? data.blocks : (Array.isArray(data.content) ? data.content : [])
      const docVersion = data.version === 2 ? 2 : 1
      const now = Date.now()
      await db.prepare(
        `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET user_id = excluded.user_id`
      ).bind(
        draftId, uid,
        String(data.title ?? "Untitled"), now, blocks.length,
        String(data.selectedId ?? ""),
        JSON.stringify(data.pdfOptions ?? {}),
        data.template ? String(data.template) : null,
        data.agentSessionId ? String(data.agentSessionId) : null,
        now,
        docVersion,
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
