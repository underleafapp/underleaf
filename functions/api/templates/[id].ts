import { getSessionUser } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { isRateLimited } from "../utils/rate-limit"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../types/environment"
import { getLogger } from "../types/context"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  const userId = sessionUser.user.id

  const templateId = params.id as string
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const raw = await env.AGENT_SESSIONS.get(`templates:${userId}`, "json")
    const templates = Array.isArray(raw) ? raw : []
    const filtered = templates.filter((t: any) => t.id !== templateId)

    if (filtered.length === templates.length) {
      return json({ error: "Template not found" }, 404, cors)
    }

    await env.AGENT_SESSIONS.put(`templates:${userId}`, JSON.stringify(filtered))
    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
