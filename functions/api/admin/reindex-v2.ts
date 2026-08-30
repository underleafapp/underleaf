import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { validateDocument } from "../utils/document-validation"
import { r2Key } from "../utils/drafts"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"

interface Env {
  DB: D1Database
  DATA_BUCKET: R2Bucket
}

const PAGE_SIZE = 100

/**
 * Repairs missing V2 D1 index rows without ever touching V1 objects. This is
 * intentionally operator-only and resumable: invoke it with the returned
 * cursor until `done` is true.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  const session = await getContextSessionUser(context).catch(() => null)
  if (!session || session.user.whitelisted !== 1) return json({ error: "Not found" }, 404, cors)

  let cursor: string | undefined
  try {
    const body = await context.request.json().catch(() => ({})) as { cursor?: unknown }
    if (typeof body.cursor === "string" && body.cursor) cursor = body.cursor
  } catch {}

  const listed = await context.env.DATA_BUCKET.list({ prefix: "drafts/", cursor, limit: PAGE_SIZE })
  let indexed = 0
  let skipped = 0
  for (const object of listed.objects) {
    const match = /^drafts\/([^/]+)\/([^/]+)\/draft\.json$/.exec(object.key)
    if (!match) continue
    const [, userId, draftId] = match
    const body = await context.env.DATA_BUCKET.get(object.key)
    if (!body) { skipped++; continue }
    const parsed = validateDocument(migrateDocumentToCurrent(await body.json()))
    if (!parsed.success || parsed.data.id !== draftId) { skipped++; continue }
    const existing = await context.env.DB.prepare("SELECT id FROM drafts WHERE id = ?").bind(draftId).first()
    if (existing) continue
    const updatedAt = Number.isFinite(Date.parse(parsed.data.updatedAt)) ? Date.parse(parsed.data.updatedAt) : object.uploaded.getTime()
    const createdAt = Number.isFinite(Date.parse(parsed.data.createdAt)) ? Date.parse(parsed.data.createdAt) : updatedAt
    await context.env.DB.prepare(
      "INSERT INTO drafts (id, user_id, title, updated_at, created_at, version, folder_id, node_count, document_version, object_key) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 2, ?)",
    ).bind(draftId, userId, parsed.data.title, updatedAt, createdAt, parsed.data.folderId ?? null, parsed.data.content.length, r2Key(userId, draftId)).run()
    indexed++
  }
  return json({ indexed, skipped, cursor: listed.truncated ? listed.cursor : null, done: !listed.truncated }, 200, cors)
}
