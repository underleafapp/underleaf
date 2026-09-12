import { isRateLimited } from "../utils/rate-limit"
import { getContextSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import { json, problem, rateLimited } from "../utils/response"
import { parseQuery, sessionListQuerySchema } from "../utils/request-schemas"
import type { SessionApiEnv } from "../types/environment"
import { getLogger, type ApiFunction } from "../types/context"
import { listSessions } from "./repository"

type Env = SessionApiEnv

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 30, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) return problem("Authentication required", 401, "ACCOUNT_REQUIRED", cors)
  const userId = sessionUser.user.id

  try {
    const url = new URL(request.url)
    const parsedQuery = parseQuery(url.searchParams, sessionListQuerySchema)
    if (!parsedQuery.success) {
      return problem("Invalid session list query", 400, "INVALID_REQUEST", cors, parsedQuery.error.issues)
    }
    const { limit, offset, draftId } = parsedQuery.data

    const sessions = await listSessions(env.DB, { userId, limit, offset, draftId })

    return json(sessions, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to list sessions", { error: err })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}
