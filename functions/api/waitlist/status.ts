interface Env {
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const url = new URL(request.url)
  const email = url.searchParams.get("email")?.toLowerCase().trim()

  if (!email) {
    const { getSessionUser } = await import("../utils/auth")
    const result = await getSessionUser(request, env)
    if (!result || !result.user.email) {
      return new Response(JSON.stringify({ error: "Email or authentication required" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    }
    const entry = await env.DB.prepare(
      "SELECT position, status, referral_code, referred_by FROM waitlist WHERE email = ?"
    ).bind(result.user.email).first<{ position: number; status: string; referral_code: string; referred_by: string | null }>()

    if (!entry) {
      return new Response(JSON.stringify({ on_waitlist: false }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    return new Response(JSON.stringify({ on_waitlist: true, ...entry }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  const entry = await env.DB.prepare(
    "SELECT position, status, referral_code, referred_by FROM waitlist WHERE email = ?"
  ).bind(email).first<{ position: number; status: string; referral_code: string; referred_by: string | null }>()

  if (!entry) {
    return new Response(JSON.stringify({ on_waitlist: false }), {
      headers: { "Content-Type": "application/json" },
    })
  }

  return new Response(JSON.stringify({ on_waitlist: true, ...entry }), {
    headers: { "Content-Type": "application/json" },
  })
}
