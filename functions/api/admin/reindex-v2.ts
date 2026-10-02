import { getContextSessionUser, isAdminUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { validateDocument } from "../utils/document-validation"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"
import { readJsonBody } from "../utils/limits"
import type { AdminEnv, ApiEnv, ObjectStorageEnv } from "../types/environment"
import { boundedCursor, runAdminJob } from "./job-runner"
import { commitRecoveredDraft, getCommittedDraftVersion } from "../utils/draft-commits"

type Env = ApiEnv & ObjectStorageEnv & AdminEnv

const PAGE_SIZE = 100
const MAX_R2_CURSOR_LENGTH = 2048

// `pre-schema2-*` objects are forensic snapshots made by the canonicalizer,
// not live document candidates. Reindexing one would restore a deliberately
// retired representation after an index loss. Other immutable versions,
// including completed `schema2-*` migrations, remain recoverable.
const CANONICAL_OBJECT = /^drafts\/([^/]+)\/([^/]+)\/(draft\.json|versions\/(?!pre-schema2-)[^/]+\.json)$/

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
      const commit = await getCommittedDraftVersion(context.env, userId, draftId)
      if (!commit || commit.object_key !== object.key) return { metrics: { skipped: 1 } }
      const body = await context.env.DATA_BUCKET.get(commit.object_key)
      if (!body) return { metrics: { skipped: 1 } }
      const raw = await body.json()
      const parsed = validateDocument(migrateDocumentToCurrent(raw))
      if (!parsed.success || parsed.data.id !== draftId) return { metrics: { skipped: 1 } }
      const existing = await context.env.DB.prepare("SELECT id FROM drafts WHERE id = ?").bind(draftId).first()
      if (existing) return {}
      if (itemDryRun) return { metrics: { wouldIndex: 1 } }
      const updatedAt = Number.isFinite(Date.parse(parsed.data.updatedAt)) ? Date.parse(parsed.data.updatedAt) : object.uploaded.getTime()
      const createdAt = Number.isFinite(Date.parse(parsed.data.createdAt)) ? Date.parse(parsed.data.createdAt) : updatedAt
      // Give recovery a fresh CAS generation; old tabs must conflict even
      // when their historical version happens to match the recovered object.
      const version = commit.version + 1
      const target = `drafts/${userId}/${draftId}/versions/recovery-${crypto.randomUUID()}.json`
      await context.env.DATA_BUCKET.put(target, JSON.stringify(parsed.data), { httpMetadata: { contentType: "application/json" } })
      const result = await commitRecoveredDraft(context.env, {
        draftId, userId, title: parsed.data.title, updatedAt, createdAt, version,
        nodeCount: parsed.data.content.length, target,
      })
      if (!result[0].results?.length) return { metrics: { skipped: 1 } }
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
