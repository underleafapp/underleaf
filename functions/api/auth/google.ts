import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_REDIRECT_URI: string
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited, retryAfter } = await isRateLimited(env.AGENT_SESSIONS, ip, 10, 60, "auth")
  if (limited) {
    return new Response("Too many attempts", {
      status: 429,
      headers: { "Retry-After": String(retryAfter ?? 60) },
    })
  }

  if (!env.GOOGLE_CLIENT_ID) {
    console.error("GOOGLE_CLIENT_ID environment variable is missing")
    return new Response("Google OAuth client ID is not configured on the server", { status: 500 })
  }

  const requestUrl = new URL(request.url)
  const redirectUri = env.GOOGLE_REDIRECT_URI || `${requestUrl.origin}/api/auth/callback`

  const state = crypto.randomUUID()
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  })

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`
  const isSecure = requestUrl.protocol === "https:"
  const cookieFlags = `Path=/; HttpOnly; SameSite=Lax; Max-Age=600${isSecure ? "; Secure" : ""}`

  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Set-Cookie": `auth_state=${state}; ${cookieFlags}`,
    },
  })
}
