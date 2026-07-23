import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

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
    const url = new URL(request.url)
    const draftId = url.searchParams.get("draftId")
    let data: unknown = null
    if (draftId) {
      data = await env.AGENT_SESSIONS.get(`${userId}::${draftId}::${id}`, "json")
    }
    if (!data) {
      data = await env.AGENT_SESSIONS.get(`${userId}::${id}`, "json")
    }
    if (!data) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    return new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to load session", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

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
    const url = new URL(request.url)
    const draftId = url.searchParams.get("draftId")
    const keysToDelete: string[] = []
    if (draftId) keysToDelete.push(`${userId}::${draftId}::${id}`)
    keysToDelete.push(`${userId}::${id}`)
    let found = false
    for (const key of keysToDelete) {
      const exists = await env.AGENT_SESSIONS.get(key, "json")
      if (exists) {
        await env.AGENT_SESSIONS.delete(key)
        found = true
      }
    }
    if (!found) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    logger.info("Session deleted", { sessionId: id, userId })
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to delete session", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const id = params.id as string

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
    let body: { title?: string }
    try {
      body = await request.json()
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!body.title || typeof body.title !== "string" || body.title.trim().length === 0) {
      return new Response(JSON.stringify({ error: "title is required and must be a non-empty string" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const title = body.title.trim()

    const url = new URL(request.url)
    const draftId = url.searchParams.get("draftId")
    let session: unknown = null
    let key: string | null = null

    if (draftId) {
      key = `${userId}::${draftId}::${id}`
      session = await env.AGENT_SESSIONS.get(key, "json")
    }
    if (!session) {
      key = `${userId}::${id}`
      session = await env.AGENT_SESSIONS.get(key, "json")
    }

    if (!session || typeof session !== "object") {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const updated = {
      ...(session as Record<string, unknown>),
      title,
      updatedAt: new Date().toISOString(),
    }

    await env.AGENT_SESSIONS.put(key!, JSON.stringify(updated))
    logger.info("Session renamed", { sessionId: id, userId, title })

    return new Response(JSON.stringify(updated), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to update session", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}