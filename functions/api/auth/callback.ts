import { parseCookies } from "../utils/auth"
import { isRateLimited } from "../utils/rate-limit"
import type { AdminEnv, ApiEnv, GoogleOAuthSecretEnv, SessionStoreEnv } from "../types/environment"
import { getLogger } from "../types/context"
import type { Logger } from "../utils/logger"
import {
  GoogleOAuthClient,
  GoogleOAuthProviderError,
  OAuthIdentityService,
  OAuthSessionIssuer,
  OAuthStateStore,
  issueDesktopAuthorizationCode,
  parseStoredOAuthState,
} from "./oauth-services"

type Env = ApiEnv & SessionStoreEnv & GoogleOAuthSecretEnv & AdminEnv

const OAUTH_STATE_COOKIE = "__oauth_state"

function frontendUrl(env: Env, requestUrl: URL): string {
  return env.FRONTEND_URL || `${requestUrl.protocol}//${requestUrl.host}`
}

function errorRedirect(env: Env, requestUrl: URL, code: string): Response {
  const redirectUrl = new URL(frontendUrl(env, requestUrl))
  redirectUrl.searchParams.set("auth_error", code)
  return new Response(null, { status: 302, headers: { Location: redirectUrl.toString() } })
}

export async function handleCallback(request: Request, env: Env, logger: Logger): Promise<Response> {
  try {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
    const { limited } = await isRateLimited(env.DB, ip, 10, 60, "auth")
    if (limited) {
      return new Response("Too many attempts", { status: 429 })
    }

    const url = new URL(request.url)
    const code = url.searchParams.get("code")
    const state = url.searchParams.get("state")
    const error = url.searchParams.get("error")

    if (error) {
      logger.info("Google OAuth error", { error })
      return errorRedirect(env, url, "access_denied")
    }

    if (!code || !state) {
      return errorRedirect(env, url, "invalid_state")
    }

    const browserBinding = parseCookies(request.headers.get("Cookie"))[OAUTH_STATE_COOKIE]
    if (!browserBinding) {
      return errorRedirect(env, url, "invalid_state")
    }

    const stateStore = new OAuthStateStore(env.AGENT_SESSIONS)
    let storedState: string | null
    try {
      storedState = await stateStore.get(state)
    } catch (err) {
      logger.error("OAuth state lookup failed", { error: err })
      return new Response("Internal server error", { status: 500 })
    }
    const stored = storedState ? parseStoredOAuthState(storedState) : null
    if (!stored || stored.browserBinding !== browserBinding) {
      return errorRedirect(env, url, "invalid_state")
    }

    // Single-use: consume the state immediately so the callback cannot be replayed.
    try {
      await stateStore.delete(state)
    } catch (err) {
      logger.error("OAuth state delete failed", { error: err })
      // Continuing here turns a transient KV failure into a replayable OAuth
      // callback for the remainder of the state TTL. Do not exchange the
      // provider code until the single-use claim has been consumed.
      return new Response("Internal server error", { status: 500 })
    }

    const googleClient = new GoogleOAuthClient()
    let googleUser
    try {
      const accessToken = await googleClient.exchangeCode(code, {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        redirectUri: env.GOOGLE_REDIRECT_URI,
      })
      googleUser = await googleClient.getIdentity(accessToken)
    } catch (err) {
      if (err instanceof GoogleOAuthProviderError && err.stage === "token") {
        logger.error("Token exchange failed", { error: err.providerMessage ?? err.message })
      } else if (err instanceof GoogleOAuthProviderError) {
        logger.error("Failed to fetch user info", { status: err.status })
      } else {
        throw err
      }
      return errorRedirect(env, url, "provider")
    }

    const identity = new OAuthIdentityService(env.DB)
    const { userId: dbUserId, isNew } = await identity.upsertGoogleUser(googleUser)

    if (stored.desktopChallenge && stored.desktopState) {
      const desktopCode = await issueDesktopAuthorizationCode(env.DB, {
        userId: dbUserId,
        codeChallenge: stored.desktopChallenge,
      })

      const handoff = new URL("underleaf://auth")
      handoff.searchParams.set("code", desktopCode)
      handoff.searchParams.set("state", stored.desktopState)
      const headers = new Headers({ Location: handoff.toString(), "Cache-Control": "no-store" })
      headers.append("Set-Cookie", `${OAUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${url.protocol === "https:" ? "; Secure" : ""}`)
      return new Response(null, { status: 302, headers })
    }

    // Create the session; the returned cookie is set on this origin so the
    // session ID never has to appear in the redirect URL.
    const { cookie } = await new OAuthSessionIssuer(env.DB).issue(dbUserId)

    const redirectBase = new URL(frontendUrl(env, url))
    const redirectUrl = stored.returnTo ? new URL(stored.returnTo, redirectBase.origin) : redirectBase
    if (isNew && !stored.returnTo) {
      redirectUrl.searchParams.set("is_new", "true")
    }

    const sessionCookie = url.protocol === "https:" ? `${cookie}; Secure` : cookie

    const responseHeaders = new Headers()
    responseHeaders.set("Location", redirectUrl.toString())
    responseHeaders.append("Set-Cookie", sessionCookie)
    // Clear the one-time browser binding after a successful callback.
    responseHeaders.append(
      "Set-Cookie",
      `${OAUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${url.protocol === "https:" ? "; Secure" : ""}`,
    )

    return new Response(null, { status: 302, headers: responseHeaders })
  } catch (err) {
    logger.error("auth/callback failed", { error: err })
    return new Response("Authentication failed", { status: 500 })
  }
}

/** Pages compatibility adapter for direct endpoint tests and local tooling. */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  return handleCallback(context.request, context.env, getLogger(context))
}
