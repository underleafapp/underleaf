import { isRateLimited } from "./utils/rate-limit"
import { json } from "./utils/cors"
import { truncate, serializedSize, readJsonBody, MAX_LOG_BODY, MAX_LOG_EVENTS, MAX_LOG_MESSAGE, MAX_LOG_CONTEXT } from "./utils/limits"
import type { Logger } from "./utils/logger"

interface Env {
  DB: D1Database
}

interface ClientLogEvent {
  timestamp: number
  level: string
  message: string
  url: string
  userAgent: string
  context?: Record<string, unknown>
}

interface LogBody {
  events: ClientLogEvent[]
  traceId?: string
  environment?: string
}

function sanitizeContext(context: unknown): Record<string, unknown> | undefined {
  if (typeof context !== "object" || context === null || Array.isArray(context)) return undefined
  const sanitized: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(context)) {
    const next = { ...sanitized, [key]: typeof value === "string" ? truncate(value, 1000) : value }
    if (serializedSize(next) > MAX_LOG_CONTEXT) break
    sanitized[key] = next[key]
  }
  return sanitized
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger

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
    const parsed = await readJsonBody<LogBody>(context.request, MAX_LOG_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    if (!body.events || !Array.isArray(body.events) || body.events.length === 0) {
      return new Response(JSON.stringify({ error: "events array is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    if (body.events.length > MAX_LOG_EVENTS) {
      return new Response(JSON.stringify({ error: `events array exceeds ${MAX_LOG_EVENTS} item limit` }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    for (const event of body.events.slice(0, MAX_LOG_EVENTS)) {
      const logFn = event.level === "error" ? logger.error
        : event.level === "warn" ? logger.warn
        : logger.info
      logFn.call(logger, truncate(event.message, MAX_LOG_MESSAGE), {
        clientTimestamp: event.timestamp,
        clientUrl: truncate(event.url, 1000),
        clientUserAgent: truncate(event.userAgent, 1000),
        clientTraceId: truncate(body.traceId, 200),
        clientEnvironment: truncate(body.environment, 100),
        ...sanitizeContext(event.context),
      })
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("Failed to process client log batch", {
      error: err instanceof Error ? err.message : String(err),
    })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
}
