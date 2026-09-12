import { isRateLimited } from "./utils/rate-limit"
import { json } from "./utils/response"
import { truncate, readJsonBody, MAX_LOG_BODY } from "./utils/limits"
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
      name: string
      value: number
      rating?: string
      delta?: number
      id?: string
      url?: string
      userAgent?: string
      route?: string
    }>(context.request, MAX_LOG_BODY)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    if (!body.name || body.value === undefined) {
      return new Response(JSON.stringify({ error: "name and value are required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }

    logger.info("web-vital", {
      vitalName: truncate(body.name, 200),
      vitalValue: body.value,
      vitalRating: truncate(body.rating, 20),
      vitalDelta: body.delta,
      vitalId: truncate(body.id, 200),
      vitalRoute: truncate(body.route, 80),
      url: truncate(body.url, 500),
      userAgent: truncate(body.userAgent, 500),
    })

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("Failed to process vitals report", {
      error: err,
    })
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }
}
