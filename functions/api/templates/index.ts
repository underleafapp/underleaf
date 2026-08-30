import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { readJsonBody, serializedSize, MAX_TEMPLATES, MAX_TEMPLATE_SIZE } from "../utils/limits"
import type { Logger } from "../utils/logger"
import { documentContentSchema } from "../utils/document-validation"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 60, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const raw = await env.AGENT_SESSIONS.get(`templates:${userId}`, "json")
    const templates = Array.isArray(raw) ? raw : []
    return json({ templates }, 200, cors)
  } catch (err) {
    logger.error("Failed to list templates", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  const userId = sessionUser ? sessionUser.user.id : (request.headers.get("x-user-id") ?? "")
  if (!userId) return json({ error: "Authentication required" }, 401, cors)

  try {
    const parsed = await readJsonBody<Record<string, unknown>>(request, MAX_TEMPLATE_SIZE + 64 * 1024)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    if (!body.id || !body.name) {
      return json({ error: "Missing required fields: id, name" }, 400, cors)
    }
    const content = documentContentSchema.safeParse(body.content)
    if (!content.success) return json({ error: "A valid Plate content value is required" }, 400, cors)

    const template = { ...body, content: content.data, category: "custom", updatedAt: Date.now() }
    if (serializedSize(template) > MAX_TEMPLATE_SIZE) {
      return json({ error: `Template exceeds ${(MAX_TEMPLATE_SIZE / 1024 / 1024).toFixed(1)} MB limit` }, 400, cors)
    }

    const raw = await env.AGENT_SESSIONS.get(`templates:${userId}`, "json")
    const templates = Array.isArray(raw) ? raw : []

    const existingIndex = templates.findIndex((t: any) => t.id === body.id)

    if (existingIndex >= 0) {
      templates[existingIndex] = template
    } else {
      if (templates.length >= MAX_TEMPLATES) {
        return json({ error: `You can save up to ${MAX_TEMPLATES} templates. Delete one to save a new template.` }, 400, cors)
      }
      templates.push(template)
    }

    await env.AGENT_SESSIONS.put(`templates:${userId}`, JSON.stringify(templates))

    return json({ template }, 200, cors)
  } catch (err) {
    logger.error("Failed to save template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
