import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { ensureDraftIndexed } from "../utils/permissions"
import { deleteDraftResource, r2Key } from "../utils/drafts"
import { buildDraftPreview } from "../utils/draft-preview"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_DRAFT_BODY, MAX_DOC_BLOCKS, MAX_BLOCK_DATA, MAX_TITLE } from "../utils/limits"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  DATA_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 120, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const draftRow = await env.DB.prepare(
      "SELECT version, user_id, folder_id FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number; user_id: string; folder_id: string | null }>()

    let ownerId: string | null = draftRow?.user_id ?? null
    let version = draftRow?.version ?? 1
    let folderId = draftRow?.folder_id ?? null

    if (!ownerId) {
      ownerId = await ensureDraftIndexed(env.DB, env.DATA_BUCKET, draftId, userId, xUserId)
      if (!ownerId) {
        return json({ error: "Draft not found" }, 404, cors)
      }
      const indexed = await env.DB.prepare(
        "SELECT version, folder_id FROM drafts WHERE id = ?"
      ).bind(draftId).first<{ version: number; folder_id: string | null }>()
      version = indexed?.version ?? 1
      folderId = indexed?.folder_id ?? null
    }

    // Ownership gate: the row may exist under another user's namespace (or be
    // re-indexed for them) — never serve a draft the caller does not own.
    if (ownerId !== userId && ownerId !== xUserId) {
      return json({ error: "Draft not found" }, 404, cors)
    }

    const obj = await env.DATA_BUCKET.get(r2Key(ownerId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const data = await obj.json() as Record<string, unknown>
    if (new URL(request.url).searchParams.get("preview") === "1") {
      return json({
        id: draftId,
        title: typeof data.title === "string" ? data.title : "",
        blocks: buildDraftPreview(data),
      }, 200, cors)
    }
    return json({ ...data, _version: version, folderId: (data.folderId as string | null) ?? folderId }, 200, cors)
  } catch (err) {
    logger.error("Failed to get draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.DATA_BUCKET, draftId, userId, xUserId)

  // Ownership gate: if the row already exists under another user's namespace,
  // never let this caller write into it (the requester's own namespace is
  // still claimable — that is how anonymous drafts are created).
  if (ownerId && ownerId !== userId && ownerId !== xUserId) {
    return json({ error: "Draft not found" }, 404, cors)
  }

  const effectiveOwnerId = ownerId ?? userId

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const isV2 = body.version === 2
    const blocks = Array.isArray(body.blocks) ? body.blocks : []
    // V2 documents persist the Plate value as `content` — the drafts index
    // still keeps a block_count column for the document list, so count the
    // top-level Plate nodes when no legacy blocks array is present.
    const content = isV2 && Array.isArray(body.content) ? body.content : []
    const blockCount = blocks.length > 0 ? blocks.length : content.length

    if (!body.title && !body.blocks && !isV2) {
      return json({ error: "Missing required fields: title, blocks" }, 400, cors)
    }
    if (isV2 && (typeof body.id !== "string" || body.id !== draftId || !Array.isArray(body.content))) {
      return json({ error: "Invalid V2 document content" }, 400, cors)
    }
    if (isV2 && content.some((node) => {
      if (typeof node !== "object" || node === null) return true
      const element = node as Record<string, unknown>
      return typeof element.id !== "string" || typeof element.type !== "string"
    })) {
      return json({ error: "Invalid V2 document content" }, 400, cors)
    }

    if (blocks.length > MAX_DOC_BLOCKS || content.length > MAX_DOC_BLOCKS) {
      return json({ error: `Blocks array exceeds ${MAX_DOC_BLOCKS} item limit` }, 400, cors)
    }

    for (const block of [...blocks, ...content]) {
      if (typeof block === "object" && block !== null && serializedSize(block) > MAX_BLOCK_DATA) {
        const blockId = typeof (block as Record<string, unknown>).id === "string" ? (block as Record<string, unknown>).id : "unknown"
        const label = isV2 && content.includes(block) ? "Content node" : "Block"
        return json({ error: `${label} ${blockId} exceeds ${(MAX_BLOCK_DATA / 1024).toFixed(0)} KB limit` }, 400, cors)
      }
    }

    if (typeof body.title === "string" && body.title.length > MAX_TITLE) {
      return json({ error: `Title exceeds ${MAX_TITLE} character limit` }, 400, cors)
    }

    const now = Date.now()

    const clientVersion = typeof body.clientVersion === "number" ? body.clientVersion : null
    if (clientVersion !== null) {
      const current = await env.DB.prepare(
        "SELECT version, user_id FROM drafts WHERE id = ?"
      ).bind(draftId).first<{ version: number; user_id: string }>()

      if (current && current.version !== clientVersion) {
        return json({
          error: "Version conflict",
          currentVersion: current.version,
          message: "This draft has been modified by someone else. Refresh to see the latest changes.",
        }, 409, cors)
      }
    }

    await env.DATA_BUCKET.put(r2Key(effectiveOwnerId, draftId), JSON.stringify(body), {
      httpMetadata: { contentType: "application/json" },
    })

    const hasFolderField = "folderId" in body || "folder_id" in body
    const targetFolderId = hasFolderField
      ? (typeof (body.folderId ?? body.folder_id) === "string" && String(body.folderId ?? body.folder_id).trim()
        ? String(body.folderId ?? body.folder_id).trim()
        : null)
      : null

    const updated = hasFolderField
      ? await env.DB.prepare(
        `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at, version, folder_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT (id) DO UPDATE SET
           title = excluded.title,
           updated_at = excluded.updated_at,
           block_count = excluded.block_count,
           selected_id = excluded.selected_id,
           pdf_options = excluded.pdf_options,
           template = excluded.template,
           agent_session_id = excluded.agent_session_id,
           folder_id = excluded.folder_id,
           version = version + 1
         RETURNING version`
      ).bind(
        draftId,
        effectiveOwnerId,
        String(body.title ?? "Untitled"),
        now,
        blockCount,
        String(body.selectedId ?? ""),
        JSON.stringify(body.pdfOptions ?? {}),
        body.template ? String(body.template) : null,
        body.agentSessionId ? String(body.agentSessionId) : null,
        now,
        targetFolderId,
      ).first<{ version: number }>()
      : await env.DB.prepare(
        `INSERT INTO drafts (id, user_id, title, updated_at, block_count, selected_id, pdf_options, template, agent_session_id, created_at, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT (id) DO UPDATE SET
           title = excluded.title,
           updated_at = excluded.updated_at,
           block_count = excluded.block_count,
           selected_id = excluded.selected_id,
           pdf_options = excluded.pdf_options,
           template = excluded.template,
           agent_session_id = excluded.agent_session_id,
           version = version + 1
         RETURNING version`
      ).bind(
        draftId,
        effectiveOwnerId,
        String(body.title ?? "Untitled"),
        now,
        blockCount,
        String(body.selectedId ?? ""),
        JSON.stringify(body.pdfOptions ?? {}),
        body.template ? String(body.template) : null,
        body.agentSessionId ? String(body.agentSessionId) : null,
        now,
      ).first<{ version: number }>()

    // Record marketplace template usage on the first save of a new draft.
    // Unique-user dedupe makes autosaves/re-creations unable to farm the
    // counter. Best-effort: never fail the save because tracking failed.
    if (!ownerId && typeof body.template === "string" && body.template.startsWith("market-")) {
      try {
        const templateRow = await env.DB.prepare(
          "SELECT author_id FROM marketplace_templates WHERE id = ?"
        ).bind(body.template).first<{ author_id: string }>()

        if (templateRow && templateRow.author_id !== userId) {
          const inserted = await env.DB.prepare(
            "INSERT INTO marketplace_template_usage (template_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
          ).bind(body.template, userId, Math.floor(now / 1000)).run()

          if (inserted.meta.changes === 1) {
            await env.DB.prepare(
              "UPDATE marketplace_templates SET usage_count = usage_count + 1 WHERE id = ?"
            ).bind(body.template).run()
          }
        }
      } catch (err) {
        logger.warn("Failed to record template usage", { error: err, templateId: body.template, draftId })
      }
    }

    return json({ success: true, version: updated?.version ?? 1 }, 200, cors)
  } catch (err) {
    logger.error("Failed to save draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "drafts")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  try {
    const status = await deleteDraftResource(env.DB, env.DATA_BUCKET, draftId, userId, xUserId)
    if (status === "not-found") return json({ error: "Draft not found" }, 404, cors)
    if (status === "forbidden") return json({ error: "Only the draft owner can delete" }, 403, cors)
    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete draft", { error: err, draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
