import { getSessionUser } from "../utils/auth"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const logger = context.data.logger as Logger
  try {
    const { env, request } = context
    const result = await getSessionUser(request, env)
    if (!result) {
      return new Response(JSON.stringify({ user: null }), {
        headers: { "Content-Type": "application/json" },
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
      headers: { "Content-Type": "application/json" },
    })
  } catch (err) {
    logger.error("auth/me failed", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
}
