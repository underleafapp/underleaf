import { getSessionUser } from "../../../../utils/auth"
import { getCorsHeaders } from "../../../../utils/cors"
import { isRateLimited } from "../../../../utils/rate-limit"
import type { Logger } from "../../../../utils/logger"
import type { Env } from "../../../types"
import { getSessionTurn, requestAgentTurnCancellation } from "../../../turns"

function json(value: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  })
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/**
 * Request cancellation for a durable agent turn. The endpoint is idempotent:
 * cancelling an already terminal turn returns its current terminal state.
 * The worker observes cancel_requested around provider/tool boundaries and
 * records the final cancelled outcome.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))
  const logger = context.data.logger as Logger
  const sessionId = typeof params.sessionId === "string" ? params.sessionId : ""
  const turnId = typeof params.turnId === "string" ? params.turnId : ""
  if (!sessionId || !turnId) return json({ error: "Invalid turn identity", code: "INVALID_TURN_ID" }, 400, cors)

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const rate = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (rate.limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter: rate.retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(rate.retryAfter ?? 60), ...cors },
    })
  }

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) return json({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }, 401, cors)
  const userId = sessionUser.user.id

  try {
    const existing = await getSessionTurn(env.DB, userId, sessionId, turnId)
    if (!existing) return json({ error: "Turn not found", code: "TURN_NOT_FOUND" }, 404, cors)
    const turn = await requestAgentTurnCancellation(env.DB, userId, sessionId, turnId)
    if (!turn) return json({ error: "Turn not found", code: "TURN_NOT_FOUND" }, 404, cors)
    return json({
      ok: true,
      code: turn.cancelRequested || turn.status === "cancelled" ? "CANCEL_REQUESTED" : "ALREADY_TERMINAL",
      turn,
    }, 200, cors)
  } catch (error) {
    logger.error("Failed to request agent turn cancellation", { error, userId, sessionId, turnId })
    return json({ error: "Unable to cancel this turn", code: "CANCELLATION_UNAVAILABLE" }, 503, cors)
  }
}
