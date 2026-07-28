import { getSessionUser } from "../../../../utils/auth"
import { getCorsHeaders, json } from "../../../../utils/cors"
import { ensureDraftIndexed, requireDraftAccess } from "../../../../utils/permissions"
import { isRateLimited } from "../../../../utils/rate-limit"
import type { Logger } from "../../../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

const COMBINED_TTL = 120

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "locks")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const blockId = params.blockId as string
  if (!draftId || !blockId) return json({ error: "Missing draft or block id" }, 400, cors)

  const ownerId = await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)
  if (!ownerId) return json({ error: "Draft not found" }, 404, cors)

  const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
  if (!allowed) return json({ error: "You do not have permission to edit this draft" }, 403, cors)

  const kvKey = `block_locks:${draftId}`

  try {
    const raw = await env.AGENT_SESSIONS.get(kvKey)
    let allLocks: Record<string, { userId: string; userName: string | null; userEmail: string; acquiredAt: number; expiresAt: number }> = {}
    if (raw) {
      try {
        allLocks = JSON.parse(raw)
      } catch (e) {
        logger.warn("[lock] failed to parse locks data", { error: String(e), draftId })
      }
    }

    const existing = allLocks[blockId]
    if (existing && existing.userId !== userId) {
      const userName = sessionUser?.user?.name ?? request.headers.get("x-user-name") ?? existing.userName
      return json({
        error: "Block is locked",
        lockedBy: { id: existing.userId, name: existing.userName, email: existing.userEmail },
      }, 409, cors)
    }

    const userName = sessionUser?.user?.name ?? request.headers.get("x-user-name") ?? "Unknown"
    const userEmail = sessionUser?.user?.email ?? request.headers.get("x-user-email") ?? ""
    allLocks[blockId] = {
      userId,
      userName,
      userEmail,
      acquiredAt: Date.now(),
      expiresAt: Date.now() + 60000,
    }
    await env.AGENT_SESSIONS.put(kvKey, JSON.stringify(allLocks), { expirationTtl: COMBINED_TTL })

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to acquire lock", { error: err instanceof Error ? err.message : String(err), draftId, blockId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const xUserId = request.headers.get("x-user-id") ?? ""
  const userId = sessionUser ? sessionUser.user.id : xUserId
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  const draftId = params.id as string
  const blockId = params.blockId as string
  if (!draftId || !blockId) return json({ error: "Missing draft or block id" }, 400, cors)

  const kvKey = `block_locks:${draftId}`

  try {
    const raw = await env.AGENT_SESSIONS.get(kvKey)
    if (!raw) return json({ success: true }, 200, cors)

    let allLocks: Record<string, { userId: string; userName: string | null; userEmail: string; acquiredAt: number; expiresAt: number }> = {}
    try {
      allLocks = JSON.parse(raw)
    } catch (e) {
      logger.warn("[lock] failed to parse locks data for delete", { error: String(e), draftId })
    }
    const existing = allLocks[blockId]
    if (existing && existing.userId !== userId) {
      const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "edit", xUserId)
      if (!allowed) {
        return json({ error: "You cannot release another user's lock" }, 403, cors)
      }
    }

    delete allLocks[blockId]

    if (Object.keys(allLocks).length === 0) {
      await env.AGENT_SESSIONS.delete(kvKey)
    } else {
      await env.AGENT_SESSIONS.put(kvKey, JSON.stringify(allLocks), { expirationTtl: COMBINED_TTL })
    }

    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to release lock", { error: err instanceof Error ? err.message : String(err), draftId, blockId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
