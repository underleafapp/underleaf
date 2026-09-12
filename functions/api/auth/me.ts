import { getSessionUser } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import type { ApiEnv } from "../types/environment"
import { getLogger } from "../types/context"

type Env = ApiEnv

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = getLogger(context)
  try {
    const { env, request } = context
    const cors = getCorsHeaders(request.headers.get("Origin"))
    const result = await getSessionUser(request, env)
    if (!result) {
      return new Response(JSON.stringify({ user: null }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...cors },
      })
    }

    const { user } = result

    return new Response(JSON.stringify({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatar_url: user.avatar_url,
        plan: user.plan,
        whitelisted: user.whitelisted,
        onboarding_completed_at: user.onboarding_completed_at,
      },
    }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...cors },
    })
  } catch (err) {
    logger.error("auth/me failed", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...getCorsHeaders(context.request.headers.get("Origin")) },
    })
  }
}
