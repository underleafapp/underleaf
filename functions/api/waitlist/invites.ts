import { getSessionUser } from "../utils/auth"

const INVITES_PER_USER = 5

interface Env {
  DB: D1Database
}

function generateInviteCode(index: number): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let suffix = ""
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)]
  }
  return `UNDER-${suffix}`
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  if (!result.user.whitelisted) {
    return new Response(JSON.stringify({ error: "Access denied" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    })
  }

  const codes = await env.DB.prepare(
    "SELECT id, code, used_by_email, used_at, created_at FROM invite_codes WHERE owner_user_id = ? ORDER BY created_at ASC"
  ).bind(result.user.id).all<{ id: string; code: string; used_by_email: string | null; used_at: number | null; created_at: number }>()

  const unused = codes.results.filter((c) => !c.used_at)

  if (unused.length === 0 && codes.results.length < INVITES_PER_USER) {
    const now = Date.now()
    const remaining = INVITES_PER_USER - codes.results.length
    for (let i = 0; i < remaining; i++) {
      const id = crypto.randomUUID()
      const code = generateInviteCode(i)
      await env.DB.prepare(
        "INSERT INTO invite_codes (id, code, owner_user_id, created_at) VALUES (?, ?, ?, ?)"
      ).bind(id, code, result.user.id, now).run()
      codes.results.push({ id, code, used_by_email: null, used_at: null, created_at: now })
    }
  }

  return new Response(JSON.stringify({ codes: codes.results }), {
    headers: { "Content-Type": "application/json" },
  })
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ error: "Authentication required" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })
  }

  if (!result.user.whitelisted) {
    return new Response(JSON.stringify({ error: "Access denied" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    })
  }

  const body = await request.json() as { count?: number }
  const count = Math.min(body.count ?? INVITES_PER_USER, INVITES_PER_USER)

  const existingCount = await env.DB.prepare(
    "SELECT COUNT(*) as count FROM invite_codes WHERE owner_user_id = ?"
  ).bind(result.user.id).first<{ count: number }>()

  if (existingCount && existingCount.count >= INVITES_PER_USER) {
    return new Response(JSON.stringify({ error: "Max invite codes already generated" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    })
  }

  const now = Date.now()
  const toGenerate = Math.min(count, INVITES_PER_USER - (existingCount?.count ?? 0))
  const codes: { code: string; created_at: number }[] = []

  for (let i = 0; i < toGenerate; i++) {
    const id = crypto.randomUUID()
    const code = generateInviteCode(i)
    await env.DB.prepare(
      "INSERT INTO invite_codes (id, code, owner_user_id, created_at) VALUES (?, ?, ?, ?)"
    ).bind(id, code, result.user.id, now).run()
    codes.push({ code, created_at: now })
  }

  return new Response(JSON.stringify({ codes }), {
    headers: { "Content-Type": "application/json" },
  })
}
