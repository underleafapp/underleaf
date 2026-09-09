import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { draftVersionKey, r2Key } from "../utils/drafts"
import { validateDocument } from "../utils/document-validation"
import { readJsonBody } from "../utils/limits"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"

interface Env {
  DB: D1Database
  DATA_BUCKET: R2Bucket
  ADMIN_EMAILS?: string
  ADMIN_USER_IDS?: string
}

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

    const snapshotKey = draftVersionKey(row.user_id, row.id, `pre-schema2-${row.version}`)
    const targetKey = draftVersionKey(row.user_id, row.id, `schema2-${row.version}`)
    let targetWritten = false
    try {
      await context.env.DATA_BUCKET.put(snapshotKey, JSON.stringify(raw), { httpMetadata: { contentType: "application/json" } })
      await context.env.DATA_BUCKET.put(targetKey, JSON.stringify(parsed.data), { httpMetadata: { contentType: "application/json" } })
      targetWritten = true
      const updated = await context.env.DB.prepare(
        "UPDATE drafts SET title = ?, updated_at = ?, folder_id = ?, node_count = ?, object_key = ?, version = version + 1 WHERE id = ? AND user_id = ? AND version = ? RETURNING version",
      ).bind(
        parsed.data.title,
        Date.now(),
        parsed.data.folderId ?? null,
        parsed.data.content.length,
        targetKey,
        row.id,
        row.user_id,
        row.version,
      ).first<{ version: number }>()
      if (updated) {
        migrated += 1
        targetWritten = false
      } else {
        // This immutable object never became the draft pointer. Leaving it
        // behind lets a later reindex select an uncommitted migration as the
        // newest object after an index repair.
        await context.env.DATA_BUCKET.delete(targetKey)
        targetWritten = false
        conflicted += 1
      }
    } catch (error) {
      if (targetWritten) await context.env.DATA_BUCKET.delete(targetKey).catch(() => undefined)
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
