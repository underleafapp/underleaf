import { isRateLimited } from "../utils/rate-limit"
import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import { readJsonBody, MAX_DRAFT_BODY, MAX_SESSION_BLOCKS } from "../utils/limits"
import type { Logger } from "../utils/logger"

interface Env {
  AGENT_SESSIONS: KVNamespace
  DB: D1Database
}

function parseJsonArray(value: unknown): unknown[] {
  if (typeof value !== "string") return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {}
  try {
    const parsed = JSON.parse(value)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

function parseOptionalJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "string" || !value) return undefined
  try {
    const parsed = JSON.parse(value)
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}

async function findSession(
  env: Env,
  userId: string,
  id: string,
): Promise<Record<string, unknown> | null> {
  const row = await env.DB.prepare(
    "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
  ).bind(userId, id).first<any>()
  if (!row) return null
  const now = Math.floor(Date.now() / 1000)

  return {
    id: row.id,
    draftId: row.draft_id,
    messages: parseJsonArray(row.messages),
    blocks: row.blocks === null ? null : parseJsonArray(row.blocks),
    title: row.title,
    pdfOptions: row.pdf_options === null ? null : parseJsonObject(row.pdf_options),
    blockDefaults: parseOptionalJsonObject(row.block_defaults),
    status: row.status,
    updatedAt: row.updated_at * 1000,
    continuationAvailable: row.agent_continuation_count < 1
      && typeof row.agent_continuation_token === "string"
      && typeof row.agent_continuation_expires_at === "number"
      && row.agent_continuation_expires_at > now
      && (!row.agent_continuation_claimed_until || row.agent_continuation_claimed_until <= now),
    continuationReason: row.agent_continuation_reason ?? undefined,
    continuationToken: row.agent_continuation_count < 1
      && typeof row.agent_continuation_token === "string"
      && typeof row.agent_continuation_expires_at === "number"
      && row.agent_continuation_expires_at > now
      && (!row.agent_continuation_claimed_until || row.agent_continuation_claimed_until <= now)
      ? row.agent_continuation_token
      : undefined,
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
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
    const found = await findSession(env, userId, id)
    if (!found) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    return new Response(JSON.stringify(found), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to load session", { error: err })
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
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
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
    const found = await findSession(env, userId, id)
    if (!found) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    await env.DB.prepare("DELETE FROM chat_sessions WHERE user_id = ? AND id = ?")
      .bind(userId, id).run()
    logger.info("Session deleted", { sessionId: id, userId })
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to delete session", { error: err })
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
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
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
    const parsed = await readJsonBody<unknown>(request, MAX_DRAFT_BODY)
    if (!parsed.ok) return parsed.response
    if (parsed.body === null || typeof parsed.body !== "object" || Array.isArray(parsed.body)) {
      return new Response(JSON.stringify({ error: "Invalid request body" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    const body = parsed.body as { title?: unknown; blocks?: unknown; pdfOptions?: unknown; status?: unknown }

    if (Array.isArray(body.blocks) && body.blocks.length > MAX_SESSION_BLOCKS) {
      return new Response(JSON.stringify({ error: `Blocks array exceeds ${MAX_SESSION_BLOCKS} item limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const row = await env.DB.prepare(
      "SELECT * FROM chat_sessions WHERE user_id = ? AND id = ?"
    ).bind(userId, id).first<any>()

    if (!row) {
      return new Response(JSON.stringify({ error: "Session not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const nowUnix = Math.floor(Date.now() / 1000)
    const title = typeof body.title === "string" && body.title ? body.title.trim() : row.title
    const blockValues = Array.isArray(body.blocks) ? body.blocks : parseJsonArray(row.blocks)
    const blocks = JSON.stringify(blockValues)
    const pdfOptionValues = body.pdfOptions !== null && typeof body.pdfOptions === "object" && !Array.isArray(body.pdfOptions)
      ? body.pdfOptions as Record<string, unknown>
      : parseJsonObject(row.pdf_options)
    const pdfOptions = JSON.stringify(pdfOptionValues)
    const status = typeof body.status === "string" && body.status ? body.status : row.status

    await env.DB.prepare(
      `UPDATE chat_sessions SET title = ?, blocks = ?, pdf_options = ?, status = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`
    ).bind(title, blocks, pdfOptions, status, nowUnix, userId, id).run()

    logger.info("Session updated", { sessionId: id, userId })

    const updated = {
      id: row.id,
      draftId: row.draft_id,
      title,
      blocks: blockValues,
      pdfOptions: pdfOptionValues,
      status,
      updatedAt: nowUnix * 1000,
    }
    return new Response(JSON.stringify(updated), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to update session", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
