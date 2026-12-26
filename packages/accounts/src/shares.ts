import type { Env } from "./platform"
import { ApiError, json, randomId, readBody } from "./http"
import { authenticate, requireUser, type Signed } from "./auth"
import { MAX_SHARE_BYTES, MAX_SHARES_PER_USER, MAX_TITLE_LENGTH, SHARE_ID_RE } from "./limits"
import { isRateLimited } from "./rate-limit"

/**
 * Share links: a copy of a document, published by its owner, that anyone with the link can read at /s/<id>.
 * The row (owner, title, times) is in D1; the document itself, pictures inlined, is one JSON object in R2.
 * Publishing again replaces the copy behind the same link; turning the link off deletes the copy.
 */

interface ShareRow {
  id: string
  owner_id: string
  title: string
  bytes: number
  created_at: number
  updated_at: number
}

const objectKey = (id: string) => `shares/${id}.json`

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
  const row = await env.DB.prepare("SELECT id, owner_id, title, bytes, created_at, updated_at FROM shares WHERE id = ? AND deleted_at IS NULL").bind(id).first<ShareRow>()
  // Someone else's link is "not found" too: nothing says it exists.
  if (!row || row.owner_id !== signed.user.id) throw new ApiError(404, "not_found", "No such share link.")
  return row
}

async function limitWrites(env: Env, signed: Signed): Promise<void> {
  const { limited, retryAfter } = await isRateLimited(env.DB, signed.user.id, 120, 3600, "share")
  if (limited) throw new ApiError(429, "rate_limited", "Too many shares in the last hour. Try again later.", { "Retry-After": String(retryAfter ?? 60) })
}

/** POST /api/shares */
export async function createShare(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const signed = await requireUser(request, env)
  await limitWrites(env, signed)
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM shares WHERE owner_id = ? AND deleted_at IS NULL").bind(signed.user.id).first<{ n: number }>()
  if ((count?.n ?? 0) >= MAX_SHARES_PER_USER) throw new ApiError(409, "too_many", `You have ${MAX_SHARES_PER_USER} share links. Turn some off first.`)
  const { title, payload, bytes } = await readPublish(request)
  const id = randomId(16)
  await env.SHARES.put(objectKey(id), payload, { httpMetadata: { contentType: "application/json" } })
  const row: ShareRow = { id, owner_id: signed.user.id, title, bytes, created_at: now, updated_at: now }
  await env.DB.prepare("INSERT INTO shares (id, owner_id, title, bytes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, row.owner_id, title, bytes, now, now).run()
  return json({ share: describe(request, row) }, 201)
}

/** PUT /api/shares/:id: the owner publishes a newer copy behind the same link. */
export async function updateShare(request: Request, env: Env, id: string, now = Date.now()): Promise<Response> {
  const signed = await requireUser(request, env)
  const row = await ownShare(env, signed, id)
  await limitWrites(env, signed)
  const { title, payload, bytes } = await readPublish(request)
  await env.SHARES.put(objectKey(id), payload, { httpMetadata: { contentType: "application/json" } })
  const changed = await env.DB.prepare("UPDATE shares SET title = ?, bytes = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL").bind(title, bytes, now, id).run()
  // Turned off while this copy was uploading: it must not stay behind on the server.
  if (!changed.meta.changes) {
    await env.SHARES.delete(objectKey(id))
    throw new ApiError(404, "not_found", "No such share link.")
  }
  return json({ share: describe(request, { ...row, title, bytes, updated_at: now }) })
}

/** DELETE /api/shares/:id: the link stops working at once and the copy is deleted. */
export async function deleteShare(request: Request, env: Env, id: string, now = Date.now()): Promise<Response> {
  const signed = await requireUser(request, env)
  await ownShare(env, signed, id)
  await env.DB.prepare("UPDATE shares SET deleted_at = ? WHERE id = ?").bind(now, id).run()
  await env.SHARES.delete(objectKey(id))
  return json({ ok: true })
}

/** GET /api/shares: the signed-in person's links, newest first. */
export async function listShares(request: Request, env: Env): Promise<Response> {
  const signed = await requireUser(request, env)
  const { results } = await env.DB.prepare("SELECT id, owner_id, title, bytes, created_at, updated_at FROM shares WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000")
    .bind(signed.user.id).all<ShareRow>()
  return json({ shares: results.map((row) => describe(request, row)) })
}

/** The public part of a share, for the page and its link preview; null when the link is off or never existed. */
export async function shareMeta(env: Env, id: string): Promise<{ id: string; title: string; ownerName: string | null; updatedAt: string } | null> {
  if (!SHARE_ID_RE.test(id)) return null
  const row = await env.DB.prepare("SELECT s.id, s.title, s.updated_at, u.name AS owner_name FROM shares s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND s.deleted_at IS NULL AND u.deleted_at IS NULL")
    .bind(id).first<{ id: string; title: string; updated_at: number; owner_name: string | null }>()
  return row ? { id: row.id, title: row.title, ownerName: row.owner_name, updatedAt: new Date(row.updated_at).toISOString() } : null
}

/** GET /api/shares/:id: anyone with the link, no sign-in. */
export async function readShare(request: Request, env: Env, id: string): Promise<Response> {
  const meta = await shareMeta(env, id)
  const object = meta ? await env.SHARES.get(objectKey(id)) : null
  if (!meta || !object) throw new ApiError(404, "not_found", "This link was turned off or never existed.")
  const stored = JSON.parse(await object.text()) as { document: unknown }
  const signed = await authenticate(request, env).catch(() => null)
  return json({ share: { ...meta, url: shareUrl(request, id), document: stored.document, isOwner: signed !== null && (await isOwner(env, id, signed.user.id)) } }, 200, {
    // Always asked again, so a link turned off stops at once; X-Robots-Tag keeps shared documents out of search.
    "Cache-Control": "no-cache",
    "X-Robots-Tag": "noindex",
  })
}

async function isOwner(env: Env, id: string, userId: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT 1 AS yes FROM shares WHERE id = ? AND owner_id = ?").bind(id, userId).first<{ yes: number }>()
  return row !== null
}

/** Everything a deleted account leaves behind: its links stop and their copies go. */
export async function deleteAllShares(env: Env, userId: string, now: number): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id FROM shares WHERE owner_id = ? AND deleted_at IS NULL").bind(userId).all<{ id: string }>()
  await env.DB.prepare("UPDATE shares SET deleted_at = ? WHERE owner_id = ? AND deleted_at IS NULL").bind(now, userId).run()
  for (const { id } of results) await env.SHARES.delete(objectKey(id))
}
