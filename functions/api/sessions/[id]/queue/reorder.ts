import { isRateLimited } from "../../../utils/rate-limit"
import { getContextSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/response"
import { MAX_AGENT_BODY } from "../../../utils/limits"
import { parseJsonBody } from "../../../utils/request"
import { parseRouteParam, sessionIdSchema } from "../../../utils/request-schemas"
import { json, problem, rateLimited, unauthorized } from "../../../utils/response"
import { reorderQueueSubmissions } from "../../../agent/queue"
import { queueReorderRequestSchema } from "../../../../../src/types/agent-protocol"
import type { SessionApiEnv } from "../../../types/environment"
import { getLogger, type ApiFunction } from "../../../types/context"

type Env = SessionApiEnv

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPost: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const sessionId = parseRouteParam(params, "id", sessionIdSchema)
  if (!sessionId) return problem("Invalid session ID", 400, "INVALID_SESSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) {
    return unauthorized(cors)
  }
  const userId = sessionUser.user.id

  try {
    const parsed = await parseJsonBody(request, queueReorderRequestSchema, MAX_AGENT_BODY, cors)
    if (!parsed.ok) return parsed.response

    const result = await reorderQueueSubmissions(env.DB, {
      userId,
      sessionId,
      expectedQueueRevision: parsed.data.expectedQueueRevision,
      orderedSubmissionIds: parsed.data.orderedSubmissionIds,
    })

    if (!result.ok) {
      if (result.reason === "revision_mismatch") {
        return problem("Queue was modified by another request. Please refresh and try again.", 409, "QUEUE_REVISION_MISMATCH", cors)
      }
      return problem("One or more submission IDs are invalid or no longer pending.", 400, "INVALID_SUBMISSION_IDS", cors)
    }

    return json({ ok: true, queueRevision: result.queueRevision, submissions: result.submissions }, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to reorder queue submissions", { error: err, sessionId, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}
