import { isRateLimited } from "../utils/rate-limit"
import type { ApiEnv, GoogleAuthEnv, SessionStoreEnv } from "../types/environment"
import { OAuthStateStore, validateOAuthReturnTo } from "./oauth-services"

type Env = ApiEnv & SessionStoreEnv & GoogleAuthEnv

export const OAUTH_STATE_COOKIE = "__oauth_state"
const PKCE_S256_RE = /^[A-Za-z0-9_-]{43}$/

function serializeStateCookie(value: string, request: Request): string {
  const parts = [`${OAUTH_STATE_COOKIE}=${value}`, "Path=/api/auth", "HttpOnly", "SameSite=Lax", "Max-Age=600"]
  if (new URL(request.url).protocol === "https:") parts.push("Secure")
  return parts.join("; ")
}

export async function handleGoogle(request: Request, env: Env): Promise<Response> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
  if (limited) {
    return new Response("Too many attempts", { status: 429 })
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_REDIRECT_URI) {
    console.error("[auth/google] missing GOOGLE_CLIENT_ID or GOOGLE_REDIRECT_URI env vars")
    return new Response("Internal server error", { status: 500 })
  }

  const url = new URL(request.url)
  const desktopChallenge = url.searchParams.get("desktop_challenge")
  const desktopState = url.searchParams.get("desktop_state")
  const rawReturnTo = url.searchParams.get("returnTo")
  const returnTo = rawReturnTo === null ? null : validateOAuthReturnTo(rawReturnTo)
  if ((rawReturnTo !== null && returnTo === null) || (returnTo !== null && desktopChallenge !== null)) {
    return new Response("Invalid return destination", { status: 400 })
  }
  if ((desktopChallenge === null) !== (desktopState === null)
    || (desktopChallenge !== null && (!PKCE_S256_RE.test(desktopChallenge) || !PKCE_S256_RE.test(desktopState!)))) {
    return new Response("Invalid desktop OAuth parameters", { status: 400 })
  }

  const state = crypto.randomUUID()
  // Bind the provider callback to the browser that initiated this flow. KV
  // alone is not sufficient: an attacker can otherwise start a flow for their
  // own Google account and send the callback URL to a victim.
  const browserBinding = crypto.randomUUID()
  try {
    await new OAuthStateStore(env.AGENT_SESSIONS).put(
      state,
      JSON.stringify({ browserBinding, desktopChallenge, desktopState, ...(returnTo ? { returnTo } : {}) }),
      600,
    )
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

  const googleUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params}`

  return new Response(null, {
    status: 302,
    headers: {
      Location: googleUrl,
      "Set-Cookie": serializeStateCookie(browserBinding, request),
    },
  })
}

/** Pages compatibility adapter for direct endpoint tests and local tooling. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  return handleGoogle(context.request, context.env)
}
