import { isRateLimited } from "../../../utils/rate-limit"
import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/cors"
import { readJsonBody, MAX_AGENT_BODY } from "../../../utils/limits"
import { updateQueuedSubmission, removeQueuedSubmission, restoreQueuedSubmission } from "../../../agent/queue"
import { queueUpdateRequestSchema } from "../../../../../src/types/agent-protocol"
import type { Logger } from "../../../utils/logger"

interface Env {
  DB: D1Database
  DATA_BUCKET?: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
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

  const sessionId = params.id as string
  const submissionId = params.submissionId as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const parsedBody = await readJsonBody<Record<string, unknown>>(request, MAX_AGENT_BODY)
    if (!parsedBody.ok) return parsedBody.response

    const parsed = queueUpdateRequestSchema.safeParse(parsedBody.body)
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "Invalid queue update request payload", details: parsed.error.issues }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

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
      return new Response(JSON.stringify({ error: "Queued submission not found", code: "SUBMISSION_NOT_FOUND" }), {
        status: 404,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({ ok: true, submission: result.submission, queueRevision: result.queueRevision }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to update queue submission", { error: err, sessionId, submissionId, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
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

  const sessionId = params.id as string
  const submissionId = params.submissionId as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const { ok, queueRevision } = await removeQueuedSubmission(env.DB, userId, sessionId, submissionId)
    return new Response(JSON.stringify({ ok, removedId: submissionId, queueRevision }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to remove queue submission", { error: err, sessionId, submissionId, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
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

  const sessionId = params.id as string
  const submissionId = params.submissionId as string

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const result = await restoreQueuedSubmission(env.DB, userId, sessionId, submissionId)
    if (!result) {
      return new Response(JSON.stringify({ error: "Unable to restore submission", code: "RESTORE_FAILED" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }
    return new Response(JSON.stringify({ ok: true, submission: result.submission, queueRevision: result.queueRevision }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to restore queue submission", { error: err, sessionId, submissionId, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

