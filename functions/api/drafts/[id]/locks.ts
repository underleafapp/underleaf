import { getSessionUser } from "../../utils/auth"
import { getCorsHeaders, json } from "../../utils/cors"
import { ensureDraftIndexed, requireDraftAccess } from "../../utils/permissions"
import { isRateLimited } from "../../utils/rate-limit"
import type { Logger } from "../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  RELEASES_BUCKET: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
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
  if (!draftId) return json({ error: "Missing draft id" }, 400, cors)

  await ensureDraftIndexed(env.DB, env.RELEASES_BUCKET, draftId, userId, xUserId)

  const { allowed } = await requireDraftAccess(env.DB, draftId, userId, "view", xUserId)
  if (!allowed) return json({ locks: [] }, 200, cors)

  try {
    const kvKey = `block_locks:${draftId}`
    const raw = await env.AGENT_SESSIONS.get(kvKey)
    const locks: Array<{ blockId: string; userId: string; userName: string | null; userEmail: string; acquiredAt: number }> = []

    if (raw) {
      try {
        const allLocks = JSON.parse(raw) as Record<string, { userId: string; userName: string | null; userEmail: string; acquiredAt: number; expiresAt: number }>
        const now = Date.now()
        for (const [blockId, lock] of Object.entries(allLocks)) {
          if (lock.expiresAt > now) {
            locks.push({ blockId, userId: lock.userId, userName: lock.userName, userEmail: lock.userEmail, acquiredAt: lock.acquiredAt })
          }
        }
      } catch (e) {
        logger.warn("[locks] failed to parse locks KV data", { error: String(e), draftId })
      }
    }

    return json({ locks }, 200, cors)
  } catch (err) {
    logger.error("Failed to list locks", { error: err instanceof Error ? err.message : String(err), draftId })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
