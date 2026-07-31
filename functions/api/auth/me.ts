import { getSessionUser } from "../utils/auth"
import type { Logger } from "../utils/logger"

interface Env {
  DB: D1Database
}

function hasAccess(user: { whitelisted: number }): boolean {
  return user.whitelisted === 1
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
    const accessGranted = hasAccess(user)

    let waitlistInfo: Record<string, unknown> | null = null
    if (!accessGranted && user.email) {
      const entry = await env.DB.prepare(
        "SELECT position, status FROM waitlist WHERE email = ?"
      ).bind(user.email).first<{ position: number; status: string }>()
      if (entry) {
        waitlistInfo = {
          position: entry.position,
          status: entry.status,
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
        onboarding_completed_at: user.onboarding_completed_at,
      },
      waitlist: {
        access_granted: accessGranted,
        position: waitlistInfo?.position ?? null,
        status: waitlistInfo?.status ?? null,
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
