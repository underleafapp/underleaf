export type DeleteDraftStatus = "ok" | "not-found" | "forbidden"

export function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export function draftVersionKey(userId: string, draftId: string, versionId: string): string {
  return `drafts/${userId}/${draftId}/versions/${versionId}.json`
}

export async function deleteDraftResources(
  db: D1Database,
  bucket: R2Bucket,
  draftIds: string[],
  userId: string,
  xUserId: string
): Promise<DeleteDraftStatus> {
  const uniqueIds = [...new Set(draftIds.filter(Boolean))]
  if (uniqueIds.length === 0) return "not-found"
  const placeholders = uniqueIds.map(() => "?").join(",")
  const rows = await db.prepare(
    `SELECT id, user_id, document_version FROM drafts WHERE id IN (${placeholders})`,
  ).bind(...uniqueIds).all<{ id: string; user_id: string; document_version?: number }>()
  const drafts = (rows.results ?? []).filter((row) => row.document_version === 2)
  if (drafts.length !== uniqueIds.length) return "not-found"
  if (drafts.some((draft) => draft.user_id !== userId && draft.user_id !== xUserId)) return "forbidden"

  // Enumerate all object keys before mutating D1. If listing fails, the
  // database remains untouched and a retry can safely resume cleanup.
  const objectKeys: string[] = []
  for (const draft of drafts) {
    const draftPrefix = `drafts/${draft.user_id}/${draft.id}/`
    let cursor: string | undefined
    do {
      const listed = await bucket.list({ prefix: draftPrefix, cursor, limit: 1000 })
      objectKeys.push(...listed.objects.map((object) => object.key))
      cursor = listed.truncated ? listed.cursor : undefined
    } while (cursor)
  }

  const uploadRows = await db.prepare(
    `SELECT r2_key FROM uploads WHERE draft_id IN (${placeholders})`,
  ).bind(...uniqueIds).all<{ r2_key: string }>()
  objectKeys.push(...(uploadRows.results ?? []).map((row) => row.r2_key))
  const uniqueObjectKeys = [...new Set(objectKeys)]
  if (uniqueObjectKeys.length > 0) {
    // R2 accepts a batch of keys, but keep batches bounded for large cleanup
    // requests and provider-specific request-size limits.
    for (let offset = 0; offset < uniqueObjectKeys.length; offset += 1000) {
      await bucket.delete(uniqueObjectKeys.slice(offset, offset + 1000))
    }
  }

  // D1 batches are atomic. R2 cleanup is intentionally completed first, so a
  // failed database batch leaves rows available for a retry rather than
  // leaving a partially purged set of documents.
  const userIds = [...new Set(drafts.map((draft) => draft.user_id))]
  if (userIds.length !== 1 || userIds[0] !== userId) return "forbidden"
  await db.batch([
    db.prepare(`DELETE FROM uploads WHERE draft_id IN (${placeholders})`).bind(...uniqueIds),
    db.prepare(`DELETE FROM version_snapshots WHERE user_id = ? AND draft_id IN (${placeholders})`).bind(userId, ...uniqueIds),
    db.prepare(`DELETE FROM draft_save_receipts WHERE user_id = ? AND draft_id IN (${placeholders})`).bind(userId, ...uniqueIds),
    db.prepare(`DELETE FROM drafts WHERE user_id = ? AND id IN (${placeholders})`).bind(userId, ...uniqueIds),
  ])

  return "ok"
}

export async function deleteDraftResource(
  db: D1Database,
  bucket: R2Bucket,
  draftId: string,
  userId: string,
  xUserId: string,
): Promise<DeleteDraftStatus> {
  return deleteDraftResources(db, bucket, [draftId], userId, xUserId)
}
