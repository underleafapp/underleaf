import type { Logger } from "./utils/logger"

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
    const body = await context.request.json() as {
      message: string
      stack?: string
      componentStack?: string
      url?: string
      userAgent?: string
      timestamp?: number
      traceId?: string
    }

    if (!body.message) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    logger.error(body.message, {
      stack: body.stack,
      componentStack: body.componentStack,
      url: body.url,
      userAgent: body.userAgent,
      clientTimestamp: body.timestamp,
      clientTraceId: body.traceId,
    })

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("Failed to process error report", {
      error: err instanceof Error ? err.message : String(err),
    })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
}
