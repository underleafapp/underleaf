import type { Env } from "./platform"
import { ApiError, json, randomId, readBody } from "./http"
import { authenticate, requireUser, type Signed } from "./auth"
import { MAX_SHARE_BYTES, MAX_SHARES_PER_USER, MAX_TITLE_LENGTH, SHARE_ID_RE } from "./limits"
import { isRateLimited } from "./rate-limit"
import { cleanShareCopies, publishCopy } from "./share-copies"

/**
 * Share links: a copy of a document, published by its owner, that anyone with the link can read at /s/<id>.
 * D1 decides whether the link is live and which immutable copy to read from Workers KV.
 */

interface ShareRow {
  id: string
  owner_id: string
  title: string
  bytes: number
  created_at: number
  updated_at: number
}

export function shareUrl(request: Request, id: string): string {
  return `${new URL(request.url).origin}/s/${id}`
}

function describe(request: Request, row: ShareRow) {
  return { id: row.id, url: shareUrl(request, row.id), title: row.title, bytes: row.bytes, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() }
}

/** The body of a publish: `{ document }` with an Underleaf V2 document; the title comes from it unless given. */
async function readPublish(request: Request): Promise<{ title: string; payload: string; bytes: number }> {
  if (!request.headers.get("Content-Type")?.includes("application/json")) throw new ApiError(415, "bad_request", "Send the document as JSON.")
  const text = await readBody(request, MAX_SHARE_BYTES + 4096)
  let body: unknown
  try { body = JSON.parse(text) } catch { throw new ApiError(400, "bad_request", "The body is not JSON.") }
  const document = (body as { document?: unknown } | null)?.document as Record<string, unknown> | undefined
  if (!document || typeof document !== "object" || Array.isArray(document)) throw new ApiError(400, "bad_document", "Send { document } with an Underleaf document.")
  if (document.version !== 2 || !Array.isArray(document.content)) throw new ApiError(400, "bad_document", "Only Underleaf documents (version 2) can be shared.")
  const given = (body as { title?: unknown }).title
  const raw = typeof given === "string" && given.trim() ? given : typeof document.title === "string" ? document.title : ""
  const title = raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_TITLE_LENGTH) || "Untitled document"
  const payload = JSON.stringify({ title, document })
  const bytes = new TextEncoder().encode(payload).byteLength
  if (bytes > MAX_SHARE_BYTES) throw new ApiError(413, "too_large", `The document is larger than ${MAX_SHARE_BYTES / 1024 / 1024} MB.`)
  return { title, payload, bytes }
}

async function ownShare(env: Env, signed: Signed, id: string): Promise<ShareRow> {
  if (!SHARE_ID_RE.test(id)) throw new ApiError(404, "not_found", "No such share link.")
  const row = await env.DB.prepare("SELECT id, owner_id, title, bytes, created_at, updated_at FROM published_shares WHERE id = ?").bind(id).first<ShareRow>()
  // Someone else's link is "not found" too: nothing says it exists.
  if (!row || row.owner_id !== signed.user.id) throw new ApiError(404, "not_found", "No such share link.")
  return row
}

async function limitWrites(env: Env, signed: Signed): Promise<void> {
  const { limited, retryAfter } = await isRateLimited(env.DB, signed.user.id, 120, 3600, "share")
  if (limited) throw new ApiError(429, "rate_limited", "Too many shares in the last hour. Try again later.", { "Retry-After": String(retryAfter ?? 60) })
}

async function checkShareLimit(env: Env, ownerId: string): Promise<void> {
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM published_shares WHERE owner_id = ?").bind(ownerId).first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_SHARES_PER_USER) {
    throw new ApiError(409, "too_many", `You can share up to ${MAX_SHARES_PER_USER} documents at a time. Turn off a link in Settings → Account to share another.`)
  }
}

/** POST /api/shares */
export async function createShare(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const signed = await requireUser(request, env)
  await limitWrites(env, signed)
  // Avoid a KV write when already full. Enforce the limit again atomically in the INSERT.
  await checkShareLimit(env, signed.user.id)
  const { title, payload, bytes } = await readPublish(request)
  const id = randomId(16)
  const row: ShareRow = { id, owner_id: signed.user.id, title, bytes, created_at: now, updated_at: now }
  const created = await publishCopy(env, payload, (key) => env.DB.prepare(`
    INSERT INTO shares (id, owner_id, title, bytes, created_at, updated_at, copy_key)
    SELECT ?, id, ?, ?, ?, ?, ? FROM users WHERE id = ? AND deleted_at IS NULL
      AND (SELECT COUNT(*) FROM published_shares WHERE owner_id = users.id) < ?
      AND EXISTS (SELECT 1 FROM share_cleanup WHERE copy_key = ? AND delete_after > unixepoch())
  `).bind(id, title, bytes, now, now, key, row.owner_id, MAX_SHARES_PER_USER, key))
  if (!created) {
    await checkShareLimit(env, row.owner_id)
    throw new ApiError(409, "publish_conflict", "Could not create the share link. Try again.")
  }
  return json({ share: describe(request, row) }, 201)
}

/** PUT /api/shares/:id: the owner publishes a newer copy behind the same link. */
export async function updateShare(request: Request, env: Env, id: string, now = Date.now()): Promise<Response> {
  const signed = await requireUser(request, env)
  const row = await ownShare(env, signed, id)
  await limitWrites(env, signed)
  const { title, payload, bytes } = await readPublish(request)
  const updated = await publishCopy(env, payload, (key) => env.DB.prepare(`
    UPDATE shares SET title = ?, bytes = ?, updated_at = ?, copy_key = ?
    WHERE id = ? AND owner_id = ? AND deleted_at IS NULL AND copy_key IS NOT NULL
      AND EXISTS (SELECT 1 FROM share_cleanup WHERE copy_key = ? AND delete_after > unixepoch())
  `).bind(title, bytes, now, key, id, signed.user.id, key))
  if (!updated) throw new ApiError(404, "not_found", "No such share link.")
  await cleanShareCopies(env)
  return json({ share: describe(request, { ...row, title, bytes, updated_at: now }) })
}

/** DELETE /api/shares/:id: stop the link before deleting its copy. */
export async function deleteShare(request: Request, env: Env, id: string): Promise<Response> {
  const signed = await requireUser(request, env)
  if (!SHARE_ID_RE.test(id)) throw new ApiError(404, "not_found", "No such share link.")
  const deleted = await env.DB.prepare("DELETE FROM shares WHERE id = ? AND owner_id = ? AND deleted_at IS NULL AND copy_key IS NOT NULL")
    .bind(id, signed.user.id).run()
  if (!deleted.meta.changes) throw new ApiError(404, "not_found", "No such share link.")
  await cleanShareCopies(env)
  return json({ ok: true })
}

/** GET /api/shares: the signed-in person's links, newest first. */
export async function listShares(request: Request, env: Env): Promise<Response> {
  const signed = await requireUser(request, env)
  const { results } = await env.DB.prepare("SELECT id, owner_id, title, bytes, created_at, updated_at FROM published_shares WHERE owner_id = ? ORDER BY updated_at DESC")
    .bind(signed.user.id).all<ShareRow>()
  return json({ shares: results.map((row) => describe(request, row)) })
}

async function liveShare(env: Env, id: string) {
  if (!SHARE_ID_RE.test(id)) return null
  const row = await env.DB.prepare(`SELECT s.id, s.title, s.updated_at, s.copy_key, s.owner_id, u.name AS owner_name
    FROM published_shares s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND u.deleted_at IS NULL`)
    .bind(id).first<{ id: string; title: string; updated_at: number; copy_key: string; owner_id: string; owner_name: string | null }>()
  if (!row) return null
  const meta = { id: row.id, title: row.title, ownerName: row.owner_name, updatedAt: new Date(row.updated_at).toISOString() }
  return { meta, ownerId: row.owner_id, key: row.copy_key }
}

/** The public part of a share, for the page and its link preview; null when the link is off or never existed. */
export async function shareMeta(env: Env, id: string) {
  return (await liveShare(env, id))?.meta ?? null
}

/** GET /api/shares/:id: anyone with the link, no sign-in. */
export async function readShare(request: Request, env: Env, id: string): Promise<Response> {
  const link = await liveShare(env, id)
  if (!link) throw new ApiError(404, "not_found", "This link was turned off or never existed.")
  const payload = await env.SHARE_COPIES.get(link.key).catch(() => null)
  // An unavailable or still-propagating copy does not mean the owner turned the link off.
  if (!payload) throw new ApiError(503, "storage_unavailable", "The shared copy is temporarily unavailable. Try again later.", { "Retry-After": "60" })
  const stored = JSON.parse(payload) as { document: unknown }
  const signed = await authenticate(request, env).catch(() => null)
  return json({ share: { ...link.meta, url: shareUrl(request, id), document: stored.document, isOwner: signed?.user.id === link.ownerId } }, 200, {
    "X-Robots-Tag": "noindex",
  })
}
