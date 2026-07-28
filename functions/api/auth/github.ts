import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GITHUB_CLIENT_ID: string
  GITHUB_REDIRECT_URI: string
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
  if (limited) {
    return new Response("Too many attempts", { status: 429 })
  }

  const state = crypto.randomUUID()
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: env.GITHUB_REDIRECT_URI,
    state,
    scope: "read:user user:email",
  })

  const url = `https://github.com/login/oauth/authorize?${params}`

  const cookies = [`auth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600`]

  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Set-Cookie": cookies.join(", "),
    },
  })
}
