import type { Context, MiddlewareHandler } from "hono"
import type { ApiHonoEnv } from "../types/hono"
import { isRateLimitedWithBinding } from "../utils/rate-limit"
import { rateLimited } from "../utils/response"

export interface RateLimitPolicy {
  limit: number
  periodSeconds: number
  type: string
  binding?: "RATE_LIMITER_DRAFTS"
}

/** Named policies are the single source of truth for edge throttling. */
export const rateLimitPolicies = {
  agent: { limit: 60, periodSeconds: 60, type: "agent" },
  draftRead: { limit: 60, periodSeconds: 60, type: "draft-list", binding: "RATE_LIMITER_DRAFTS" },
  draftWrite: { limit: 30, periodSeconds: 60, type: "draft-write" },
  auth: { limit: 10, periodSeconds: 60, type: "auth" },
  sessions: { limit: 30, periodSeconds: 60, type: "api" },
  templates: { limit: 60, periodSeconds: 60, type: "templates" },
  telemetry: { limit: 60, periodSeconds: 60, type: "log" },
} satisfies Record<string, RateLimitPolicy>

type PolicyName = keyof typeof rateLimitPolicies

function identity(c: Context<ApiHonoEnv>): string {
  return c.get("user")?.id ?? c.req.header("CF-Connecting-IP") ?? "unknown"
}

/** Apply one centrally named policy; D1/binding fallback stays internal. */
export function rateLimit(name: PolicyName): MiddlewareHandler<ApiHonoEnv> {
  return async (c, next) => {
    if (!c.env.DB) return next()
    const policy: RateLimitPolicy = rateLimitPolicies[name]
    const binding = policy.binding ? c.env.RATE_LIMITER_DRAFTS : undefined
    const result = await isRateLimitedWithBinding(c.env.DB, identity(c), policy.limit, policy.periodSeconds, policy.type, binding)
    if (result.limited) return rateLimited(result.retryAfter)
    await next()
  }
}
