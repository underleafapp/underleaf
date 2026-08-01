import { getSessionUser } from "../../utils/auth"
import { getCorsHeaders, json } from "../../utils/cors"
import { ensureDraftIndexed } from "../../utils/permissions"
import { isRateLimited } from "../../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_DRAFT_BODY, MAX_PATCHES, MAX_PATCH_DATA } from "../../utils/limits"
import type { Logger } from "../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

function r2Key(userId: string, draftId: string): string {
  return `drafts/${userId}/${draftId}/draft.json`
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "draft-blocks")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)

  const effectiveOwnerId = ownerId ?? userId

  try {
    const parsed = await readJsonBody<{
      patches?: Array<{ blockId: string; data: Record<string, unknown> }>
      clientVersion?: number
      selectedId?: string | null
    }>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const patches = body.patches ?? []
    if (patches.length === 0) {
      return json({ error: "No patches provided" }, 400, cors)
    }

    if (patches.length > MAX_PATCHES) {
      return json({ error: `Patches array exceeds ${MAX_PATCHES} item limit` }, 400, cors)
    }

    const validPatches = patches.filter(
      (p): p is { blockId: string; data: Record<string, unknown> } =>
        typeof p === "object" && p !== null && typeof p.blockId === "string" && p.blockId.length > 0,
    )

    for (const patch of validPatches) {
      if (serializedSize(patch.data) > MAX_PATCH_DATA) {
        return json({ error: `Patch for block ${patch.blockId} exceeds ${(MAX_PATCH_DATA / 1024).toFixed(0)} KB limit` }, 400, cors)
      }
    }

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

    const obj = await env.RELEASES_BUCKET.get(r2Key(effectiveOwnerId, draftId))
    if (!obj) return json({ error: "Draft not found" }, 404, cors)

    const currentData = await obj.json() as Record<string, unknown>
    const currentBlocks = Array.isArray(currentData.blocks) ? currentData.blocks as Array<Record<string, unknown>> : []

    const patchMap = new Map(validPatches.map(p => [p.blockId, p.data]))
    const mergedBlocks = currentBlocks.map(b => {
      const id = b.id as string
      if (patchMap.has(id)) {
        const patchData = patchMap.get(id)!
        return { ...b, data: { ...(b.data as Record<string, unknown> ?? {}), ...patchData } }
      }
      return b
    })

    const now = Date.now()

    const merged = {
      ...currentData,
      blocks: mergedBlocks,
      selectedId: body.selectedId ?? currentData.selectedId,
    }

    await env.RELEASES_BUCKET.put(r2Key(effectiveOwnerId, draftId), JSON.stringify(merged), {
      httpMetadata: { contentType: "application/json" },
    })

    await env.DB.prepare(
      `UPDATE drafts SET
        updated_at = ?,
        block_count = ?,
        selected_id = ?,
        version = version + 1
       WHERE id = ?`
    ).bind(
      now,
      mergedBlocks.length,
      String(body.selectedId ?? currentData.selectedId ?? ""),
      draftId,
    ).run()

    const updated = await env.DB.prepare(
      "SELECT version FROM drafts WHERE id = ?"
    ).bind(draftId).first<{ version: number }>()

    return json({ success: true, version: updated?.version ?? 1 }, 200, cors)
  } catch (err) {
    logger.error("Failed to patch blocks", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
