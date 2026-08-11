import { getSessionUser } from "../utils/auth"
import { r2Key } from "../utils/drafts"

interface Env {
  DB: D1Database
  DATA_BUCKET?: R2Bucket
}

// D1 allows a limited number of bound parameters per query; keep each
// UPDATE ... IN (...) statement comfortably under that limit.
const MAX_BINDINGS = 90
const MOVE_CONCURRENCY = 8

async function reownRows(db: D1Database, table: string, anonymousId: string, d1UserId: string): Promise<number> {
  const { meta } = await db.prepare(
    `UPDATE ${table} SET user_id = ? WHERE user_id = ?`
  ).bind(d1UserId, anonymousId).run()
  return meta.changes ?? 0
}

// Re-own only the rows for drafts whose objects demonstrably reached the
// authenticated key (or never existed, in which case there was nothing to
// move). Drafts whose move failed are deliberately left under the anonymous
// id. Returns the number of rows actually flipped and the ids whose chunk
// failed: chunks are independent UPDATE statements, and D1 applies each one
// atomically, so a failure on one chunk never half-applies that chunk and
// never prevents later chunks from being attempted. The flipped count comes
// from meta.changes rather than the chunk size because a concurrent sign-in
// on another tab may already have flipped this chunk's rows (the UPDATE then
// matches 0 rows); counting the chunk would over-report migrated rows.
async function reownRowsByDraft(
  db: D1Database,
  table: string,
  draftIdColumn: string,
  anonymousId: string,
  d1UserId: string,
  draftIds: string[],
): Promise<{ count: number; failed: string[] }> {
  let count = 0
  const failed: string[] = []
  for (let i = 0; i < draftIds.length; i += MAX_BINDINGS) {
    const chunk = draftIds.slice(i, i + MAX_BINDINGS)
    const placeholders = chunk.map(() => "?").join(", ")
    try {
      const { meta } = await db.prepare(
        `UPDATE ${table} SET user_id = ? WHERE user_id = ? AND ${draftIdColumn} IN (${placeholders})`
      ).bind(d1UserId, anonymousId, ...chunk).run()
      count += meta.changes ?? 0
    } catch (err) {
      console.error(`[migrate] failed to re-own ${table} rows:`, err instanceof Error ? err.message : err)
      failed.push(...chunk)
    }
  }
  return { count, failed }
}

// Version history is keyed to the same user id as the draft (the snapshots
// read path gates on user_id AND draft_id), so snapshot rows must follow the
// draft rows — but only for drafts the authenticated user now owns: a draft
// whose move failed stays under the anonymous id, and its history must stay
// with it or the draft's snapshots become unreadable and misattributed.
// Deriving the draft set from the drafts table (rather than this boot's
// eligible list) also heals a previous boot whose snapshot flip failed after
// its draft rows flipped — those rows would otherwise be orphaned under the
// anonymous id forever, unreadable by either owner.
async function reownSnapshotRows(db: D1Database, anonymousId: string, d1UserId: string): Promise<number> {
  const { meta } = await db.prepare(
    `UPDATE version_snapshots SET user_id = ?
     WHERE user_id = ? AND draft_id IN (SELECT id FROM drafts WHERE user_id = ?)`
  ).bind(d1UserId, anonymousId, d1UserId).run()
  return meta.changes ?? 0
}

async function listAnonymousDraftIds(db: D1Database, anonymousId: string): Promise<{ id: string }[] | null> {
  try {
    const { results } = await db.prepare(
      "SELECT id FROM drafts WHERE user_id = ?"
    ).bind(anonymousId).all<{ id: string }>()
    return results ?? []
  } catch (err) {
    console.error("[migrate] failed to list anonymous drafts:", err instanceof Error ? err.message : err)
    return null
  }
}

type MoveOutcome = "moved" | "no-object" | "failed"

// A draft's payload lives in R2 under a user-scoped key (r2Key embeds the
// owner id), so a row flip alone would leave the object behind and the draft
// would 404 for its new owner. The object is copied into the authenticated
// namespace before any row flip; a failed move keeps the row under the
// anonymous id, where it stays readable. A deleted-but-unreadable source
// after a successful copy is non-fatal: the object already lives at the new
// key, so the migration succeeds and the leftover is only garbage.
async function moveDraftObject(bucket: R2Bucket, anonymousId: string, d1UserId: string, draftId: string): Promise<MoveOutcome> {
  const sourceKey = r2Key(anonymousId, draftId)
  const targetKey = r2Key(d1UserId, draftId)
  try {
    const obj = await bucket.get(sourceKey)
    if (!obj) return "no-object"
    await bucket.put(targetKey, obj.body, {
      httpMetadata: obj.httpMetadata,
    })
    await bucket.delete(sourceKey).catch((err) => {
      console.warn(`[migrate] kept anonymous copy of draft ${draftId}: ${err instanceof Error ? err.message : err}`)
    })
    return "moved"
  } catch (err) {
    console.error(`[migrate] failed to move draft object ${draftId}:`, err instanceof Error ? err.message : err)
    return "failed"
  }
}

// Move each draft object with a bounded worker pool. Outcomes are recorded
// per id; the loop is deterministic (each worker pulls the next id
// synchronously before awaiting), so a failed object is attributable.
async function moveDraftObjects(
  bucket: R2Bucket,
  anonymousId: string,
  d1UserId: string,
  draftIds: { id: string }[]
): Promise<{ moved: string[]; noObject: string[]; failed: string[] }> {
  const moved: string[] = []
  const noObject: string[] = []
  const failed: string[] = []
  let cursor = 0
  const worker = async () => {
    while (cursor < draftIds.length) {
      const id = draftIds[cursor++].id
      const outcome = await moveDraftObject(bucket, anonymousId, d1UserId, id)
      if (outcome === "moved") moved.push(id)
      else if (outcome === "no-object") noObject.push(id)
      else failed.push(id)
    }
  }
  const workers = Array.from({ length: Math.min(MOVE_CONCURRENCY, draftIds.length) }, () => worker())
  await Promise.all(workers)
  return { moved, noObject, failed }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ error: "Not authenticated" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = await request.json() as { anonymousId?: string }
  const anonymousId = body.anonymousId
  if (!anonymousId) {
    return new Response(JSON.stringify({ error: "Missing anonymousId" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  const d1UserId = result.user.id
  if (anonymousId === d1UserId) {
    return new Response(JSON.stringify({ ok: true, migrated: 0 }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  // Re-own chat sessions created while anonymous. Like every re-own below,
  // this must never block signup, so a D1 hiccup or a missing table is
  // logged and skipped rather than failing the whole migration — the drafts
  // and uploads re-owns must still run.
  let chatChanges = 0
  try {
    const { meta } = await env.DB.prepare(
      "UPDATE chat_sessions SET user_id = ? WHERE user_id = ?"
    ).bind(d1UserId, anonymousId).run()
    chatChanges = meta.changes ?? 0
  } catch (err) {
    console.error("[migrate] failed to re-own chat session rows:", err instanceof Error ? err.message : err)
  }

  // Re-own images uploaded while anonymous so authenticated reads keep working
  // after signup (uploads are only served to their owner when a session exists).
  // Tolerate environments where the uploads table has not been migrated yet —
  // the chat migration must still succeed so signup is never blocked.
  let uploadChanges = 0
  try {
    uploadChanges = await reownRows(env.DB, "uploads", anonymousId, d1UserId)
  } catch (err) {
    console.error("[migrate] failed to re-own upload rows:", err instanceof Error ? err.message : err)
  }

  // Re-own drafts created while anonymous: the drafts ownership gate denies
  // any request whose user id differs from the draft row's owner, so without
  // moving these rows (and their R2 objects) the signed-in account would lose
  // every pre-signup document. Objects are copied into the authenticated
  // namespace before the D1 rows flip so a concurrent read never 404s, and a
  // row only flips once its object is proven reachable at the new key. When
  // the bucket is unavailable or the anonymous drafts cannot be listed, the
  // draft migration is skipped entirely (rows stay under the anonymous id)
  // and reported via draftsSkipped so the client can surface and retry.
  let draftsSkipped = false
  let draftsFailed: string[] = []
  let objectsMoved = 0
  let draftChanges = 0

  const draftIds = await listAnonymousDraftIds(env.DB, anonymousId)
  if (draftIds === null) {
    draftsSkipped = true
  } else if (draftIds.length > 0) {
    if (!env.DATA_BUCKET) {
      draftsSkipped = true
    } else {
      const { moved, noObject, failed } = await moveDraftObjects(env.DATA_BUCKET, anonymousId, d1UserId, draftIds)
      objectsMoved = moved.length
      draftsFailed = failed
      const eligible = [...moved, ...noObject]
      if (eligible.length > 0) {
        const { count, failed: rowFailures } = await reownRowsByDraft(
          env.DB, "drafts", "id", anonymousId, d1UserId, eligible,
        )
        draftChanges = count
        draftsFailed.push(...rowFailures)
      }
    }
  }

  // Version history is keyed to the same user id as the draft (the snapshots
  // read path gates on user_id AND draft_id), so snapshot rows must follow
  // the draft rows — see reownSnapshotRows. Safe to run even when this boot
  // skipped the draft migration: snapshots only ever move for drafts the
  // authenticated user owns.
  let snapshotChanges = 0
  try {
    snapshotChanges = await reownSnapshotRows(env.DB, anonymousId, d1UserId)
  } catch (err) {
    console.error("[migrate] failed to re-own version snapshot rows:", err instanceof Error ? err.message : err)
  }

  const migrated = chatChanges + uploadChanges + draftChanges + snapshotChanges

  // Response contract: draftsFailed mixes object-move failures and row-flip
  // failures indistinguishably. Retry behavior is identical for both (the
  // client surfaces the count and the next boot retries everything), so the
  // contract deliberately does not split them; the two kinds differ only in
  // how far the draft got (object copied or not) before it failed.
  return new Response(JSON.stringify({ ok: true, migrated, objectsMoved, draftsSkipped, draftsFailed }), {
    headers: { "Content-Type": "application/json" },
  })
}
