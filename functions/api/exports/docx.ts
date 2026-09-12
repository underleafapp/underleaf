import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import type { ApiEnv } from "../types/environment"

type Env = ApiEnv

function getCurrentWeek(d = new Date()): string {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`
}

function getDocxExportLimit(plan: string): number {
  if (plan === "premium") return 200
  if (plan === "free") return 50
  return 0
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

/** Reserve a DOCX export slot for an authenticated user. */
export async function handleDocxExport(
  request: Request,
  env: Env,
  sessionUser: { user: User } | null,
): Promise<Response> {
  const corsHeaders = getCorsHeaders(request.headers.get("Origin"))

  if (!sessionUser) {
    return new Response(JSON.stringify({ allowed: false, remaining: 0 }), {
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const { user } = sessionUser
  const plan = user.plan
  const limit = getDocxExportLimit(plan)
  if (limit === 0) {
    return new Response(JSON.stringify({ allowed: false, remaining: 0 }), {
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const week = getCurrentWeek()
  const now = Date.now()

  // Reserve the slot atomically. A read followed by an increment lets
  // concurrent tabs exceed the weekly limit.
  const reservation = await env.DB.prepare(
    `INSERT INTO docx_exports (user_id, week, count, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(user_id, week) DO UPDATE SET
       count = count + 1,
       updated_at = ?
     WHERE count < ?`
  ).bind(user.id, week, now, now, limit).run()

  if ((reservation.meta?.changes ?? 0) === 0) {
    return new Response(JSON.stringify({ allowed: false, remaining: 0 }), {
      headers: { "Content-Type": "application/json", ...corsHeaders },
    })
  }

  const row = await env.DB.prepare(
    "SELECT count FROM docx_exports WHERE user_id = ? AND week = ?"
  ).bind(user.id, week).first<{ count: number }>()
  const currentCount = row?.count ?? 1

  return new Response(JSON.stringify({ allowed: true, remaining: limit - currentCount }), {
    headers: { "Content-Type": "application/json", ...corsHeaders },
  })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env).catch(() => null)
  return handleDocxExport(context.request, context.env, sessionUser)
}
