import type { Logger } from "./utils/logger"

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

export const onRequest: PagesFunction<Record<string, unknown>> = async (context) => {
  const logger = context.data.logger as Logger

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
    const body = await context.request.json() as LogBody

    if (!body.events || !Array.isArray(body.events) || body.events.length === 0) {
      return new Response(JSON.stringify({ error: "events array is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    for (const event of body.events) {
      const logFn = event.level === "error" ? logger.error
        : event.level === "warn" ? logger.warn
        : logger.info
      logFn.call(logger, event.message, {
        clientTimestamp: event.timestamp,
        clientUrl: event.url,
        clientUserAgent: event.userAgent,
        clientTraceId: body.traceId,
        clientEnvironment: body.environment,
        ...event.context,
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
