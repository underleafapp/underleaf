import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { draftVersionKey, r2Key } from "../utils/drafts"
import { isReferencedDraftObject } from "../utils/draft-commits"
import { validateDocument } from "../utils/document-validation"
import { readJsonBody } from "../utils/limits"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"
import type { AdminEnv, ApiEnv, ObjectStorageEnv } from "../types/environment"

type Env = ApiEnv & ObjectStorageEnv & AdminEnv

const PAGE_SIZE = 50
const MAX_ADMIN_CURSOR_LENGTH = 1024

/**
 * Operator-only, resumable canonical-content migration. It snapshots the raw
 * V2 object before replacing it and uses the indexed version as a compare and
 * swap gate, making retries safe after an interrupted run.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  const session = await getContextSessionUser(context).catch(() => null)
  if (!session || !isAdminUser(session.user, context.env)) return json({ error: "Not found" }, 404, cors)

  const parsedBody = await readJsonBody<{ cursor?: unknown }>(context.request, 4 * 1024, cors)
  if (!parsedBody.ok) return parsedBody.response
  const cursor = typeof parsedBody.body.cursor === "string" && parsedBody.body.cursor.length <= MAX_ADMIN_CURSOR_LENGTH
    ? parsedBody.body.cursor
    : ""
  const rows = await context.env.DB.prepare(
    "SELECT id, user_id, version, object_key FROM drafts WHERE document_version = 2 AND id > ? ORDER BY id LIMIT ?",
  ).bind(cursor, PAGE_SIZE).all<{ id: string; user_id: string; version: number; object_key: string | null }>()

  let migrated = 0
  let unchanged = 0
  let invalid = 0
  let conflicted = 0
  for (const row of rows.results ?? []) {
    const sourceKey = row.object_key || r2Key(row.user_id, row.id)
    const source = await context.env.DATA_BUCKET.get(sourceKey)
    if (!source) {
      invalid += 1
      continue
    }
    const raw = await source.json()
    const candidate = migrateDocumentToCurrent(raw)
    const parsed = validateDocument(candidate)
    if (!parsed.success || parsed.data.id !== row.id) {
      invalid += 1
      continue
    }
    if (JSON.stringify(raw) === JSON.stringify(parsed.data)) {
      unchanged += 1
      continue
    }

    const operationId = crypto.randomUUID()
    const snapshotKey = draftVersionKey(row.user_id, row.id, `pre-schema2-${row.version}-${operationId}`)
    const targetKey = draftVersionKey(row.user_id, row.id, `schema2-${row.version}-${operationId}`)
    let targetWritten = false
    try {
      await context.env.DATA_BUCKET.put(snapshotKey, JSON.stringify(raw), { httpMetadata: { contentType: "application/json" } })
      await context.env.DATA_BUCKET.put(targetKey, JSON.stringify(parsed.data), { httpMetadata: { contentType: "application/json" } })
      targetWritten = true
      const commit = context.env.DB.prepare(
        "UPDATE drafts SET title = ?, updated_at = ?, node_count = ?, object_key = ?, version = version + 1 WHERE id = ? AND user_id = ? AND version = ? AND trashed_at IS NULL RETURNING version",
      ).bind(
        parsed.data.title,
        Date.now(),
        parsed.data.content.length,
        targetKey,
        row.id,
        row.user_id,
        row.version,
      )
      const result = await context.env.DB.batch<{ version: number }>([commit,
        context.env.DB.prepare(`INSERT OR IGNORE INTO draft_commits (object_key, draft_id, user_id, version, committed_at)
          SELECT object_key, id, user_id, version, ? FROM drafts WHERE id = ? AND object_key = ?`)
          .bind(Date.now(), row.id, targetKey),
      ])
      const updated = result[0].results?.[0]
      if (updated) {
        migrated += 1
        targetWritten = false
      } else {
        // This operation owns a unique losing object; committed versions
        // remain protected by the manifest when acknowledgements are lost.
        await context.env.DATA_BUCKET.delete(targetKey)
        targetWritten = false
        conflicted += 1
      }
    } catch (error) {
      // A D1 response can be lost after commit. Confirm the pointer before
      // compensating; on a failed reference read retain the recoverable bytes.
      if (targetWritten) {
        const reference = await isReferencedDraftObject(context.env.DB, row.id, targetKey).catch(() => true)
        if (!reference) await context.env.DATA_BUCKET.delete(targetKey).catch(() => undefined)
      }
      throw error
    }
  }

  const last = rows.results?.at(-1)?.id ?? null
  return json({
    migrated,
    unchanged,
    invalid,
    conflicted,
    cursor: rows.results?.length === PAGE_SIZE ? last : null,
    done: (rows.results?.length ?? 0) < PAGE_SIZE,
  }, 200, cors)
}
