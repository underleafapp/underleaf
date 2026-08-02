import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/cors"
import { isRateLimited } from "../utils/rate-limit"
import { getBudgetStatus } from "../utils/budget"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  const { env, request } = context
  const cors = getCorsHeaders(request.headers.get("Origin"))

  const sessionUser = await getSessionUser(request, env).catch(() => null)
  if (!sessionUser) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }

  const rateKey = sessionUser.user.id || request.headers.get("CF-Connecting-IP") || "unknown"
  const { limited, retryAfter } = await isRateLimited(env.DB, rateKey, 30, 60, "api")
  if (limited) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded", retryAfter }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter ?? 60), ...cors },
    })
  }

  const userId = sessionUser.user.id
  const userPlan = sessionUser.user.plan

  try {
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 29)
    const since = `${thirtyDaysAgo.getUTCFullYear()}-${String(thirtyDaysAgo.getUTCMonth() + 1).padStart(2, "0")}-${String(thirtyDaysAgo.getUTCDate()).padStart(2, "0")}`

    const rows = await env.DB.prepare(
      "SELECT date, tier, used_tokens FROM token_budget WHERE date >= ? ORDER BY date"
    ).bind(since).all<{ date: string; tier: string; used_tokens: number }>()

    const historyMap = new Map<string, Record<string, number>>()
    for (const row of rows.results) {
      // Skip weekly budget rows — the daily chart shows per-day usage only
      if (row.date.includes("-W")) continue
      let entry = historyMap.get(row.date)
      if (!entry) {
        entry = {}
        historyMap.set(row.date, entry)
      }
      entry[row.tier] = row.used_tokens
    }

    const history = Array.from(historyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, tiers]) => ({
        date,
        total: tiers["total"] ?? 0,
        free: tiers["free"] ?? 0,
        user: tiers[`user:${userId}`] ?? 0,
      }))

    const today = await getBudgetStatus(env, userId, userPlan)

    return new Response(JSON.stringify({ history, today }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err: unknown) {
    logger.error("Failed to fetch usage history", { error: err instanceof Error ? err.message : String(err) })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}
