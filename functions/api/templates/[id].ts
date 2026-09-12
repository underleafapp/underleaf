import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders, json } from "../utils/response"
import { isRateLimited } from "../utils/rate-limit"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../types/environment"
import { getLogger } from "../types/context"
import type { Logger } from "../utils/logger"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

type SessionUser = { user: User }

export async function handleTemplateDelete(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: SessionUser | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 30, 60, "templates")
  if (limited) return json({ error: "Too many requests" }, 429, cors)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const key = `templates:${sessionUser.user.id}`
    const raw = await env.AGENT_SESSIONS.get(key, "json")
    const templates = Array.isArray(raw) ? raw : []
    const filtered = templates.filter((entry: unknown) => (
      typeof entry !== "object" || entry === null || !("id" in entry) || entry.id !== templateId
    ))
    if (filtered.length === templates.length) return json({ error: "Template not found" }, 404, cors)
    await env.AGENT_SESSIONS.put(key, JSON.stringify(filtered))
    return json({ success: true }, 200, cors)
  } catch (err) {
    logger.error("Failed to delete template", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleTemplateDelete(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}
