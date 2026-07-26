import { getSessionUser } from "../utils/auth"

interface Env {
  DB: D1Database
}

function hasAccess(user: { whitelisted: number }): boolean {
  return user.whitelisted === 1
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context
  const result = await getSessionUser(request, env)
  if (!result) {
    return new Response(JSON.stringify({ user: null }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  const { user } = result
  const accessGranted = hasAccess(user)

  let waitlistInfo: Record<string, unknown> | null = null
  if (!accessGranted && user.email) {
    const entry = await env.DB.prepare(
      "SELECT position, status, referral_code FROM waitlist WHERE email = ?"
    ).bind(user.email).first<{ position: number; status: string; referral_code: string }>()
    if (entry) {
      waitlistInfo = {
        position: entry.position,
        status: entry.status,
        referral_code: entry.referral_code,
      }
    }
  }

  return new Response(JSON.stringify({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatar_url: user.avatar_url,
      plan: user.plan,
      whitelisted: user.whitelisted,
    },
    waitlist: {
      access_granted: accessGranted,
      position: waitlistInfo?.position ?? null,
      status: waitlistInfo?.status ?? null,
      referral_code: waitlistInfo?.referral_code ?? null,
    },
  }), {
    headers: { "Content-Type": "application/json" },
  })
}
