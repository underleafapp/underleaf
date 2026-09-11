import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { validateDocument } from "../utils/document-validation"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"
import { readJsonBody } from "../utils/limits"
import type { AdminEnv, ApiEnv, ObjectStorageEnv } from "../types/environment"
import { boundedCursor, runAdminJob } from "./job-runner"

type Env = ApiEnv & ObjectStorageEnv & AdminEnv

const PAGE_SIZE = 100
const MAX_R2_CURSOR_LENGTH = 2048

// `pre-schema2-*` objects are forensic snapshots made by the canonicalizer,
// not live document candidates. Reindexing one would restore a deliberately
// retired representation after an index loss. Other immutable versions,
// including completed `schema2-*` migrations, remain recoverable.
const CANONICAL_OBJECT = /^drafts\/([^/]+)\/([^/]+)\/(draft\.json|versions\/(?!pre-schema2-)[^/]+\.json)$/

async function latestCanonicalObject(
  bucket: R2Bucket,
  userId: string,
  draftId: string,
): Promise<R2Object | null> {
  let cursor: string | undefined
  let latest: R2Object | null = null
  do {
    const page = await bucket.list({ prefix: `drafts/${userId}/${draftId}/`, cursor, limit: 1000 })
    for (const candidate of page.objects) {
      if (!CANONICAL_OBJECT.test(candidate.key)) continue
      if (!latest || candidate.uploaded.getTime() > latest.uploaded.getTime()
        || (candidate.uploaded.getTime() === latest.uploaded.getTime() && candidate.key > latest.key)) {
        latest = candidate
      }
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return latest
}

/**
 * Repairs missing V2 D1 index rows without ever touching V1 objects. This is
 * intentionally operator-only and resumable: invoke it with the returned
 * cursor until `done` is true.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const cors = getCorsHeaders(context.request.headers.get("Origin"))
  const session = await getContextSessionUser(context).catch(() => null)
  if (!session || !isAdminUser(session.user, context.env)) return json({ error: "Not found" }, 404, cors)

  const parsedBody = await readJsonBody<{ cursor?: unknown; dryRun?: unknown }>(context.request, 4 * 1024, cors)
  if (!parsedBody.ok) return parsedBody.response
  const cursor = boundedCursor(parsedBody.body.cursor, MAX_R2_CURSOR_LENGTH)
  const dryRun = parsedBody.body.dryRun === true
  const job = await runAdminJob({
    cursor,
    limit: PAGE_SIZE,
    dryRun,
    list: async (pageCursor, limit) => {
      const listed = await context.env.DATA_BUCKET.list({ prefix: "drafts/", cursor: pageCursor, limit })
      return {
        items: listed.objects,
        nextCursor: listed.truncated ? listed.cursor : null,
        done: !listed.truncated,
      }
    },
    key: (object) => object.key,
    process: async (object, { dryRun: itemDryRun }) => {
      // Current saves are immutable version objects. Keep accepting the
      // pre-versioned draft.json layout so this repair can restore either
      // generation after an index loss.
      const match = CANONICAL_OBJECT.exec(object.key)
      if (!match) return {}
      const [, userId, draftId] = match
      const latest = await latestCanonicalObject(context.env.DATA_BUCKET, userId, draftId)
      if (!latest || latest.key !== object.key) return {}
      const body = await context.env.DATA_BUCKET.get(latest.key)
      if (!body) return { metrics: { skipped: 1 } }
      const parsed = validateDocument(migrateDocumentToCurrent(await body.json()))
      if (!parsed.success || parsed.data.id !== draftId) return { metrics: { skipped: 1 } }
      const existing = await context.env.DB.prepare("SELECT id FROM drafts WHERE id = ?").bind(draftId).first()
      if (existing) return {}
      if (itemDryRun) return { metrics: { wouldIndex: 1 } }
      const updatedAt = Number.isFinite(Date.parse(parsed.data.updatedAt)) ? Date.parse(parsed.data.updatedAt) : latest.uploaded.getTime()
      const createdAt = Number.isFinite(Date.parse(parsed.data.createdAt)) ? Date.parse(parsed.data.createdAt) : updatedAt
      await context.env.DB.prepare(
        "INSERT INTO drafts (id, user_id, title, updated_at, created_at, version, node_count, document_version, object_key) VALUES (?, ?, ?, ?, ?, 1, ?, 2, ?)",
      ).bind(draftId, userId, parsed.data.title, updatedAt, createdAt, parsed.data.content.length, latest.key).run()
      return { metrics: { indexed: 1 } }
    },
  })
  const metrics = job.metrics
  return json({
    indexed: metrics.indexed ?? 0,
    skipped: metrics.skipped ?? 0,
    ...(dryRun ? { dryRun: true, wouldIndex: metrics.wouldIndex ?? 0 } : {}),
    cursor: job.checkpoint.cursor,
    done: job.checkpoint.done,
  }, 200, cors)
}
