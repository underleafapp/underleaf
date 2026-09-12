import { isRateLimited } from "./utils/rate-limit"
import { json } from "./utils/response"
import { truncate, readJsonBody, MAX_LOG_BODY, MAX_LOG_MESSAGE } from "./utils/limits"
import type { ApiEnv } from "./types/environment"
import { getLogger } from "./types/context"

type Env = ApiEnv

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)

  const ip = context.request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(context.env.DB, ip, 60, 60, "log")
  if (limited) {
    return json({ error: "Rate limit exceeded", retryAfter }, 429)
  }

  if (context.request.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    })
  }

  if (context.request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 })
  }

  try {
    const parsed = await readJsonBody<{
      message: string
      name?: string
      stack?: string
      cause?: string
      componentStack?: string
      url?: string
      userAgent?: string
      timestamp?: number
      traceId?: string
    }>(context.request, MAX_LOG_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    if (!body.message) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    logger.error(truncate(body.message, MAX_LOG_MESSAGE), {
      name: truncate(body.name, 200),
      stack: truncate(body.stack, MAX_LOG_MESSAGE),
      cause: truncate(body.cause, MAX_LOG_MESSAGE),
      componentStack: truncate(body.componentStack, MAX_LOG_MESSAGE),
      url: truncate(body.url, 1000),
      userAgent: truncate(body.userAgent, 1000),
      clientTimestamp: body.timestamp,
      clientTraceId: truncate(body.traceId, 200),
      ip: ip === "unknown" ? undefined : ip,
      cfRay: context.request.headers.get("cf-ray") ?? undefined,
    })

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("Failed to process error report", {
      error: err,
    })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
}
