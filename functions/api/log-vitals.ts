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
      name: string
      value: number
      rating?: string
      delta?: number
      id?: string
      url?: string
      userAgent?: string
    }

    if (!body.name || body.value === undefined) {
      return new Response(JSON.stringify({ error: "name and value are required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    logger.info("web-vital", {
      vitalName: body.name,
      vitalValue: body.value,
      vitalRating: body.rating,
      vitalDelta: body.delta,
      vitalId: body.id,
      url: body.url,
      userAgent: body.userAgent,
    })

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("Failed to process vitals report", {
      error: err instanceof Error ? err.message : String(err),
    })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
}
