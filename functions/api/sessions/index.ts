import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

interface SessionListItem {
  id: string
  title: string
  updatedAt: number
  draftId?: string
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  let userId: string
  if (sessionUser) {
    userId = sessionUser.user.id
  } else {
    userId = request.headers.get("x-user-id") ?? ""
    if (!userId) {
      return new Response(JSON.stringify({ error: "Missing x-user-id header" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
  }

  try {
    const listResult = await env.AGENT_SESSIONS.list({ prefix: `${userId}::`, limit: 100 })
    const sessionMap = new Map<string, SessionListItem>()

    const fetches = listResult.keys.map(k => env.AGENT_SESSIONS.get(k.name, "json"))
    const results = await Promise.all(fetches)

    for (let i = 0; i < listResult.keys.length; i++) {
      const data = results[i] as Record<string, unknown> | null
      if (data && data.id) {
        const id = String(data.id)
        const updatedAt = typeof data.updatedAt === "number" ? data.updatedAt : (typeof data.updatedAt === "string" ? new Date(data.updatedAt).getTime() : 0)
        const item: SessionListItem = {
          id,
          title: (data.title as string) || "Untitled Session",
          updatedAt,
          draftId: data.draftId as string | undefined,
        }

        const existing = sessionMap.get(id)
        if (!existing || item.updatedAt > existing.updatedAt) {
          sessionMap.set(id, item)
        }
      }
    }

    const sessions = Array.from(sessionMap.values()).sort((a, b) => b.updatedAt - a.updatedAt)

    return new Response(JSON.stringify(sessions), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to list sessions", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}