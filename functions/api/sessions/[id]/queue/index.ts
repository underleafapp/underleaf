import { isRateLimited } from "../../../utils/rate-limit"
import { getSessionUser } from "../../../utils/auth"
import { getCorsHeaders } from "../../../utils/cors"
import { readJsonBody, MAX_AGENT_BODY } from "../../../utils/limits"
import { listQueuedSubmissions, enqueueSubmission } from "../../../agent/queue"
import { queueEnqueueRequestSchema } from "../../../../../src/types/agent-protocol"
import type { Logger } from "../../../utils/logger"

interface Env {
  DB: D1Database
  DATA_BUCKET?: R2Bucket
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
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

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Authentication required", code: "ACCOUNT_REQUIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
  const userId = sessionUser.user.id

  try {
    const data = await listQueuedSubmissions(env.DB, userId, sessionId)
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to list queue submissions", { error: err, sessionId, userId })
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

    const parsed = queueEnqueueRequestSchema.safeParse(parsedBody.body)
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "Invalid queue enqueue request payload", details: parsed.error.issues }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const { submission, queueRevision } = await enqueueSubmission(env.DB, {
      userId,
      sessionId,
      clientMessageId: parsed.data.clientMessageId,
      message: parsed.data.message,
      attachments: parsed.data.attachments,
      modelPreference: parsed.data.modelPreference,
      reasoningEffort: parsed.data.reasoningEffort,
    })

    return new Response(JSON.stringify({ ok: true, submission, queueRevision }), {
      status: 201,
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to enqueue submission", { error: err, sessionId, userId })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
