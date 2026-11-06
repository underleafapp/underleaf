import type { AgentActor } from "../auth/agent-service"
import { changeEventStatement } from "./change-feed"

export type DeleteDraftStatus = "ok" | "not-found" | "forbidden"

export interface DraftLifecycleReceipt {
  resourceId: string
  operationId: string
  requestHash: string
  resultJson: string
  expectedVersion: number
  expectedObjectKey: string | null
}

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
  xUserId: string,
  actor?: AgentActor,
  lifecycleReceipt?: DraftLifecycleReceipt,
): Promise<DeleteDraftStatus> {
  const uniqueIds = [...new Set(draftIds.filter(Boolean))]
  if (uniqueIds.length === 0) return "not-found"
  const placeholders = uniqueIds.map(() => "?").join(",")
  const rows = lifecycleReceipt
    ? await db.prepare(`SELECT id, user_id, document_version FROM drafts WHERE id IN (${placeholders})`)
      .bind(...uniqueIds).all<{ id: string; user_id: string; document_version?: number }>()
    : await db.prepare(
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
  const now = Date.now()
  const deletionEvents = drafts.map((draft) => changeEventStatement(db, {
    userId: draft.user_id,
    draftId: draft.id,
    type: "document.deleted",
    occurredAt: now,
    actor: actor ?? { type: "user", userId },
    onlyIfDraftExists: true,
    ...(lifecycleReceipt ? { onlyIfPreviousStatementChanged: true } : {}),
    payload: {
      permanent: true,
      ...(lifecycleReceipt ? { operationId: lifecycleReceipt.operationId } : {}),
    },
  }))
  const tombstones = drafts.map((draft) => lifecycleReceipt
    ? db.prepare(`INSERT OR IGNORE INTO draft_tombstones (id, user_id, deleted_at)
        SELECT id, user_id, ? FROM drafts WHERE id = ? AND user_id = ? AND document_version = 2
          AND version = ? AND object_key IS ?`)
      .bind(now, draft.id, draft.user_id, lifecycleReceipt.expectedVersion, lifecycleReceipt.expectedObjectKey)
    : db.prepare("INSERT OR IGNORE INTO draft_tombstones (id, user_id, deleted_at) VALUES (?, ?, ?)")
      .bind(draft.id, draft.user_id, now))
  const cleanupGuard = lifecycleReceipt
    ? " AND EXISTS (SELECT 1 FROM document_lifecycle_receipts WHERE user_id = ? AND resource_id = ? AND operation_id = ? AND request_hash = ?)"
    : ""
  const cleanupValues: Array<string | number> = lifecycleReceipt
    ? [userId, lifecycleReceipt.resourceId, lifecycleReceipt.operationId, lifecycleReceipt.requestHash]
    : []
  const statements: D1PreparedStatement[] = [
    ...tombstones,
    ...deletionEvents,
    ...(lifecycleReceipt ? [db.prepare(`INSERT OR IGNORE INTO document_lifecycle_receipts
      (user_id, resource_id, operation_id, request_hash, result_json, created_at)
      SELECT ?, ?, ?, ?, ?, ? FROM drafts WHERE id = ? AND user_id = ? AND document_version = 2
        AND version = ? AND object_key IS ? AND changes() > 0`)
      .bind(userId, lifecycleReceipt.resourceId, lifecycleReceipt.operationId, lifecycleReceipt.requestHash,
        lifecycleReceipt.resultJson, now, lifecycleReceipt.resourceId, userId, lifecycleReceipt.expectedVersion, lifecycleReceipt.expectedObjectKey)] : []),
    db.prepare(`DELETE FROM uploads WHERE draft_id IN (${placeholders})${cleanupGuard}`).bind(...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM version_snapshots WHERE user_id = ? AND draft_id IN (${placeholders})${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM draft_save_receipts WHERE user_id = ? AND draft_id IN (${placeholders})${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM draft_commits WHERE user_id = ? AND draft_id IN (${placeholders})${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM document_operation_receipts WHERE user_id = ? AND draft_id IN (${placeholders})${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM document_members WHERE draft_id IN (SELECT id FROM drafts WHERE user_id = ? AND id IN (${placeholders}))${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
    db.prepare(`DELETE FROM drafts WHERE user_id = ? AND id IN (${placeholders})${cleanupGuard}`)
      .bind(userId, ...uniqueIds, ...cleanupValues),
  ]
  await db.batch(statements)

  if (lifecycleReceipt) {
    const stored = await db.prepare(`SELECT request_hash FROM document_lifecycle_receipts
      WHERE user_id = ? AND resource_id = ? AND operation_id = ?`)
      .bind(userId, lifecycleReceipt.resourceId, lifecycleReceipt.operationId).first<{ request_hash: string }>()
    if (!stored || stored.request_hash !== lifecycleReceipt.requestHash) return "not-found"
  }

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
  actor?: AgentActor,
  lifecycleReceipt?: DraftLifecycleReceipt,
): Promise<DeleteDraftStatus> {
  return deleteDraftResources(db, bucket, [draftId], userId, xUserId, actor, lifecycleReceipt)
}
