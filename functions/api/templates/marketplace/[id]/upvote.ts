import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/cors"
import type { Logger } from "../../../utils/logger"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env)
  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const templateId = params.id as string
  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT id FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first()

    if (!existing) return json({ error: "Template not found" }, 404, cors)

    const existingUpvote = await env.DB.prepare(
      "SELECT 1 FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
    ).bind(templateId, sessionUser.user.id).first()

    if (existingUpvote) {
      await env.DB.prepare(
        "DELETE FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
      ).bind(templateId, sessionUser.user.id).run()

      await env.DB.prepare(
        "UPDATE marketplace_templates SET upvotes = MAX(0, upvotes - 1) WHERE id = ?"
      ).bind(templateId).run()

      return json({ upvoted: false, upvotes: 0 }, 200, cors)
    }

    const now = Math.floor(Date.now() / 1000)
    await env.DB.prepare(
      "INSERT INTO marketplace_template_upvotes (template_id, user_id, created_at) VALUES (?, ?, ?)"
    ).bind(templateId, sessionUser.user.id, now).run()

    await env.DB.prepare(
      "UPDATE marketplace_templates SET upvotes = upvotes + 1 WHERE id = ?"
    ).bind(templateId).run()

    const updated = await env.DB.prepare(
      "SELECT upvotes FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ upvotes: number }>()

    return json({ upvoted: true, upvotes: updated?.upvotes ?? 0 }, 200, cors)
  } catch (err) {
    logger.error("Failed to toggle upvote", { error: err instanceof Error ? err.message : String(err) })
    return json({ error: "Internal server error" }, 500, cors)
  }
}
