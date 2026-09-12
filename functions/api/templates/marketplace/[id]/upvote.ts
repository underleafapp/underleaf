import { getSessionUser, type User } from "../../../utils/auth"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import type { CoreEnv, DatabaseEnv, SessionStoreEnv } from "../../../types/environment"
import { getLogger } from "../../../types/context"
import type { Logger } from "../../../utils/logger"

type Env = CoreEnv & DatabaseEnv & SessionStoreEnv

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handleMarketplaceUpvote(
  request: Request,
  env: Env,
  templateId: string | undefined,
  sessionUser: { user: User } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) return json({ error: "Authentication required" }, 401, cors)

  const userRateLimit = await isRateLimited(env.DB, sessionUser.user.id, 30, 60, "marketplace_upvote")
  const ip = request.headers.get("CF-Connecting-IP")
  const ipRateLimit = ip
    ? await isRateLimited(env.DB, ip, 60, 60, "marketplace_upvote_ip")
    : { limited: false, retryAfter: null }
  const rateLimit = userRateLimit.limited ? userRateLimit : ipRateLimit
  if (userRateLimit.limited || ipRateLimit.limited) {
    return json(
      { error: "Too many requests" },
      429,
      { ...cors, "Retry-After": String(rateLimit.retryAfter ?? 60) },
    )
  }

  if (!templateId) return json({ error: "Missing template id" }, 400, cors)

  try {
    const existing = await env.DB.prepare(
      "SELECT id, author_id FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ id: string; author_id: string }>()

    if (!existing) return json({ error: "Template not found" }, 404, cors)

    if (existing.author_id === sessionUser.user.id) {
      return json({ error: "You can't upvote your own template" }, 403, cors)
    }

    const existingUpvote = await env.DB.prepare(
      "SELECT 1 FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
    ).bind(templateId, sessionUser.user.id).first()

    const now = Math.floor(Date.now() / 1000)
    if (existingUpvote) {
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM marketplace_template_upvotes WHERE template_id = ? AND user_id = ?"
        ).bind(templateId, sessionUser.user.id),
        env.DB.prepare(
          "UPDATE marketplace_templates SET upvotes = MAX(0, upvotes - 1) WHERE id = ?"
        ).bind(templateId),
      ])
    } else {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO marketplace_template_upvotes (template_id, user_id, created_at) VALUES (?, ?, ?)"
        ).bind(templateId, sessionUser.user.id, now),
        env.DB.prepare(
          "UPDATE marketplace_templates SET upvotes = upvotes + 1 WHERE id = ?"
        ).bind(templateId),
      ])
    }

    const updated = await env.DB.prepare(
      "SELECT upvotes FROM marketplace_templates WHERE id = ?"
    ).bind(templateId).first<{ upvotes: number }>()

    return json({ upvoted: !existingUpvote, upvotes: updated?.upvotes ?? 0 }, 200, cors)
  } catch (err) {
    logger.error("Failed to toggle upvote", { error: err })
    return json({ error: "Internal server error" }, 500, cors)
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handleMarketplaceUpvote(
    context.request,
    context.env,
    context.params.id as string | undefined,
    sessionUser,
    getLogger(context),
  )
}
