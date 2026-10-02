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
    `SELECT id, user_id, document_version FROM drafts WHERE id IN (${placeholders})
     UNION SELECT id, user_id, 2 AS document_version FROM draft_tombstones WHERE id IN (${placeholders})`,
  ).bind(...uniqueIds, ...uniqueIds).all<{ id: string; user_id: string; document_version?: number }>()
  const drafts = (rows.results ?? []).filter((row) => row.document_version === 2)
  if (drafts.length !== uniqueIds.length) return "not-found"
  if (drafts.some((draft) => draft.user_id !== userId && draft.user_id !== xUserId)) return "forbidden"
  if (drafts.some((draft) => draft.user_id !== userId)) return "forbidden"

  const uploadRows = await db.prepare(
    `SELECT r2_key FROM uploads WHERE draft_id IN (${placeholders})`,
  ).bind(...uniqueIds).all<{ r2_key: string }>()
  // Establish deletion atomically before removing any bytes. A failed D1
  // transaction leaves every readable object intact; a failed R2 purge can
  // resume through the permanent tombstone without accepting new saves.
  await db.batch([
    ...drafts.map(draft => db.prepare("INSERT OR IGNORE INTO draft_tombstones (id, user_id, deleted_at) VALUES (?, ?, ?)").bind(draft.id, draft.user_id, Date.now())),
    db.prepare(`DELETE FROM uploads WHERE draft_id IN (${placeholders})`).bind(...uniqueIds),
    db.prepare(`DELETE FROM version_snapshots WHERE user_id = ? AND draft_id IN (${placeholders})`).bind(userId, ...uniqueIds),
    db.prepare(`DELETE FROM draft_save_receipts WHERE user_id = ? AND draft_id IN (${placeholders})`).bind(userId, ...uniqueIds),
    db.prepare(`DELETE FROM draft_commits WHERE user_id = ? AND draft_id IN (${placeholders})`).bind(userId, ...uniqueIds),
    db.prepare(`DELETE FROM drafts WHERE user_id = ? AND id IN (${placeholders})`).bind(userId, ...uniqueIds),
  ])

  // Enumerate after the tombstone is committed. If R2 cleanup fails, the
  // tombstone permits a retry while preventing stale saves from recreating it.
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

  objectKeys.push(...(uploadRows.results ?? []).map((row) => row.r2_key))
  const uniqueObjectKeys = [...new Set(objectKeys)]
  if (uniqueObjectKeys.length > 0) {
    // R2 accepts a batch of keys, but keep batches bounded for large cleanup
    // requests and provider-specific request-size limits.
    for (let offset = 0; offset < uniqueObjectKeys.length; offset += 1000) {
      await bucket.delete(uniqueObjectKeys.slice(offset, offset + 1000))
    }
  }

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
