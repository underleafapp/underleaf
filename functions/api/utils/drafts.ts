import { ensureDraftIndexed } from "./permissions"

export type DeleteDraftStatus = "ok" | "not-found" | "forbidden"

export function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export async function deleteDraftResource(
  db: D1Database,
  bucket: R2Bucket,
  draftId: string,
  userId: string,
  xUserId: string
): Promise<DeleteDraftStatus> {
  const ownerId = await ensureDraftIndexed(db, bucket, draftId, userId, xUserId)
  if (!ownerId) return "not-found"
  if (ownerId !== userId && ownerId !== xUserId) return "forbidden"

  const imagePrefix = `drafts/${ownerId}/${draftId}/images/`
  let cursor: string | undefined
  do {
    const listed = await bucket.list({ prefix: imagePrefix, cursor, limit: 1000 })
    if (listed.objects.length > 0) {
      await bucket.delete(listed.objects.map(o => o.key))
    }
    cursor = listed.cursor
  } while (cursor)

  await bucket.delete(r2Key(ownerId, draftId))

  await db.prepare("DELETE FROM drafts WHERE id = ? AND user_id = ?").bind(draftId, ownerId).run()

  return "ok"
}
