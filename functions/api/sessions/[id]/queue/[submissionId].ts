import { isRateLimited } from "../../../utils/rate-limit"
import { getContextSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/response"
import { MAX_AGENT_BODY } from "../../../utils/limits"
import { parseJsonBody } from "../../../utils/request"
import { parseRouteParam, sessionIdSchema, submissionIdSchema } from "../../../utils/request-schemas"
import { json, problem, rateLimited, unauthorized } from "../../../utils/response"
import { updateQueuedSubmission, removeQueuedSubmission, restoreQueuedSubmission } from "../../../agent/queue"
import { queueUpdateRequestSchema } from "../../../../../src/types/agent-protocol"
import type { SessionApiEnv } from "../../../types/environment"
import { getLogger, type ApiFunction } from "../../../types/context"

type Env = SessionApiEnv

export const onRequestOptions: ApiFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPatch: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const sessionId = parseRouteParam(params, "id", sessionIdSchema)
  const submissionId = parseRouteParam(params, "submissionId", submissionIdSchema)
  if (!sessionId) return problem("Invalid session ID", 400, "INVALID_SESSION_ID", cors)
  if (!submissionId) return problem("Invalid submission ID", 400, "INVALID_SUBMISSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) {
    return unauthorized(cors)
  }
  const userId = sessionUser.user.id

  try {
    const parsed = await parseJsonBody(request, queueUpdateRequestSchema, MAX_AGENT_BODY, cors)
    if (!parsed.ok) return parsed.response

    const result = await updateQueuedSubmission(env.DB, {
      userId,
      sessionId,
      submissionId,
      message: parsed.data.message,
      attachments: parsed.data.attachments,
      modelPreference: parsed.data.modelPreference,
      reasoningEffort: parsed.data.reasoningEffort,
    })

    if (!result) {
      return problem("Queued submission not found", 404, "SUBMISSION_NOT_FOUND", cors)
    }

    return json({ ok: true, submission: result.submission, queueRevision: result.queueRevision }, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to update queue submission", { error: err, sessionId, submissionId, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}

export const onRequestDelete: ApiFunction<Env> = async (context) => {
  const logger = getLogger(context)
  const { env, params, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, ip, 60, 60, "api")
  if (limited) {
    return rateLimited(retryAfter, cors)
  }

  const sessionId = parseRouteParam(params, "id", sessionIdSchema)
  const submissionId = parseRouteParam(params, "submissionId", submissionIdSchema)
  if (!sessionId) return problem("Invalid session ID", 400, "INVALID_SESSION_ID", cors)
  if (!submissionId) return problem("Invalid submission ID", 400, "INVALID_SUBMISSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) {
    return unauthorized(cors)
  }
  const userId = sessionUser.user.id

  try {
    const { ok, queueRevision } = await removeQueuedSubmission(env.DB, userId, sessionId, submissionId)
    return json({ ok, removedId: submissionId, queueRevision }, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to remove queue submission", { error: err, sessionId, submissionId, userId })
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
  const submissionId = parseRouteParam(params, "submissionId", submissionIdSchema)
  if (!sessionId) return problem("Invalid session ID", 400, "INVALID_SESSION_ID", cors)
  if (!submissionId) return problem("Invalid submission ID", 400, "INVALID_SUBMISSION_ID", cors)

  const sessionUser = await getContextSessionUser(context).catch(() => null)
  if (!sessionUser) {
    return unauthorized(cors)
  }
  const userId = sessionUser.user.id

  try {
    const result = await restoreQueuedSubmission(env.DB, userId, sessionId, submissionId)
    if (!result) {
      return problem("Unable to restore submission", 400, "RESTORE_FAILED", cors)
    }
    return json({ ok: true, submission: result.submission, queueRevision: result.queueRevision }, 200, cors)
  } catch (err: unknown) {
    logger.error("Failed to restore queue submission", { error: err, sessionId, submissionId, userId })
    return problem("Internal server error", 500, "INTERNAL_ERROR", cors)
  }
}
