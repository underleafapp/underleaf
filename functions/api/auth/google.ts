import { isRateLimited } from "../utils/rate-limit"

interface Env {
  DB: D1Database
  AGENT_SESSIONS: KVNamespace
  GOOGLE_CLIENT_ID: string
  GOOGLE_REDIRECT_URI: string
}

export const OAUTH_STATE_COOKIE = "__oauth_state"

function serializeStateCookie(value: string, request: Request): string {
  const parts = [`${OAUTH_STATE_COOKIE}=${value}`, "Path=/api/auth", "HttpOnly", "SameSite=Lax", "Max-Age=600"]
  if (new URL(request.url).protocol === "https:") parts.push("Secure")
  return parts.join("; ")
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
  if (limited) {
    return new Response("Too many attempts", { status: 429 })
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) {
    console.error("[auth/google] missing GOOGLE_CLIENT_ID or GOOGLE_REDIRECT_URI env vars")
    return new Response("Internal server error", { status: 500 })
  }

  const state = crypto.randomUUID()
  // Bind the provider callback to the browser that initiated this flow. KV
  // alone is not sufficient: an attacker can otherwise start a flow for their
  // own Google account and send the callback URL to a victim.
  const browserBinding = crypto.randomUUID()
  try {
    await env.AGENT_SESSIONS.put(`auth_state:${state}`, browserBinding, { expirationTtl: 600 })
  } catch (err) {
    console.error("[auth/google] failed to store OAuth state:", err)
    return new Response("Internal server error", { status: 500 })
  }

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  })

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`

  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Set-Cookie": serializeStateCookie(browserBinding, request),
    },
  })
}
