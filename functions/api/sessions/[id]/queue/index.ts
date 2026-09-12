import { isRateLimited } from "../../../utils/rate-limit"
import { getContextSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/response"
import { MAX_AGENT_BODY } from "../../../utils/limits"
import { parseJsonBody } from "../../../utils/request"
import { parseRouteParam, sessionIdSchema } from "../../../utils/request-schemas"
import { json, problem, rateLimited, unauthorized } from "../../../utils/response"
import { listQueuedSubmissions, enqueueSubmission } from "../../../agent/queue"
import { queueEnqueueRequestSchema } from "../../../../../src/types/agent-protocol"
import type { SessionApiEnv } from "../../../types/environment"
import { getLogger, type ApiFunction } from "../../../types/context"

type Env = SessionApiEnv

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: ApiFunction<Env> = async (context) => {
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
    const data = await listQueuedSubmissions(env.DB, userId, sessionId)
    return json(data, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to list queue submissions", { error: err, sessionId, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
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
    const parsed = await parseJsonBody(request, queueEnqueueRequestSchema, MAX_AGENT_BODY, cors)
    if (!parsed.ok) return parsed.response

    const { submission, queueRevision } = await enqueueSubmission(env.DB, {
      userId,
      sessionId,
      clientMessageId: parsed.data.clientMessageId,
      message: parsed.data.message,
      attachments: parsed.data.attachments,
      modelPreference: parsed.data.modelPreference,
      reasoningEffort: parsed.data.reasoningEffort,
    })

    return json({ ok: true, submission, queueRevision }, 201, cors)
  } catch (err: unknown) {
    logger.error("Failed to enqueue submission", { error: err, sessionId, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}
