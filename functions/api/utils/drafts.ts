export type DeleteDraftStatus = "ok" | "not-found" | "forbidden"

export function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export function draftVersionKey(userId: string, draftId: string, versionId: string): string {
  return `drafts/${userId}/${draftId}/versions/${versionId}.json`
}

export async function deleteDraftResource(
  db: D1Database,
  bucket: R2Bucket,
  draftId: string,
  userId: string,
  xUserId: string
): Promise<DeleteDraftStatus> {
  const draft = await db.prepare("SELECT user_id, document_version FROM drafts WHERE id = ?").bind(draftId).first<{ user_id: string; document_version?: number }>()
  if (!draft || draft.document_version !== 2) return "not-found"
  const ownerId = draft.user_id
  if (ownerId !== userId && ownerId !== xUserId) return "forbidden"

  const draftPrefix = `drafts/${ownerId}/${draftId}/`
  let cursor: string | undefined
  do {
    const listed = await bucket.list({ prefix: draftPrefix, cursor, limit: 1000 })
    if (listed.objects.length > 0) {
      await bucket.delete(listed.objects.map(o => o.key))
    }
    cursor = listed.cursor
  } while (cursor)

  // Also clean up any upload rows registered for this draft (covers both
  // draft-created and chat-created images associated with it).
  const uploadRows = await db.prepare(
    "SELECT r2_key FROM uploads WHERE draft_id = ?"
  ).bind(draftId).all<{ r2_key: string }>()
  if (uploadRows.results && uploadRows.results.length > 0) {
    await bucket.delete(uploadRows.results.map(r => r.r2_key))
  }
  await db.prepare("DELETE FROM uploads WHERE draft_id = ?").bind(draftId).run()
  await db.prepare("DELETE FROM drafts WHERE id = ? AND user_id = ?").bind(draftId, ownerId).run()

  return "ok"
}
