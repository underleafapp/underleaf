import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 5, 60, "waitlist")
  if (limited) {
    return new Response(JSON.stringify({ error: "Too many attempts" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = await request.json() as { email?: string }
  if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
    return new Response(JSON.stringify({ error: "Valid email required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  const email = body.email.toLowerCase().trim()
  const now = Date.now()

  const existing = await env.DB.prepare(
    "SELECT id, position, status, referral_code, referred_by FROM waitlist WHERE email = ?"
  ).bind(email).first<{ id: string; position: number; status: string; referral_code: string; referred_by: string | null }>()

  if (existing) {
    return new Response(JSON.stringify({
      position: existing.position,
      status: existing.status,
      referral_code: existing.referral_code,
      referred_by: existing.referred_by,
    }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  const id = crypto.randomUUID()
  const referralCode = `UNDER-${crypto.randomUUID().slice(0, 8).toUpperCase()}`

  const maxPos = await env.DB.prepare(
    "SELECT COALESCE(MAX(position), 0) as max_pos FROM waitlist"
  ).first<{ max_pos: number }>()

  const position = (maxPos?.max_pos ?? 0) + 1

  await env.DB.prepare(
    "INSERT INTO waitlist (id, email, position, status, referral_code, created_at, updated_at) VALUES (?, ?, ?, 'waiting', ?, ?, ?)"
  ).bind(id, email, position, referralCode, now, now).run()

  return new Response(JSON.stringify({
    position,
    status: "waiting",
    referral_code: referralCode,
    referred_by: null,
  }), {
    headers: { "Content-Type": "application/json" },
  })
}
