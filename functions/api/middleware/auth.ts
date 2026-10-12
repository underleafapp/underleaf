import type { Context, MiddlewareHandler } from "hono"
import { getContextSessionUser, type User } from "../utils/auth"
import { unauthorized } from "../utils/response"
import type { ApiHonoEnv } from "../types/hono"
import { cookiePrincipal } from "../auth/agent-service"

type AuthResult = { user: User }

async function resolveUser(c: Context<ApiHonoEnv>): Promise<AuthResult | null> {
  if (!c.env.DB) return null
  return getContextSessionUser({ request: c.req.raw, env: { DB: c.env.DB }, data: c.get("data") })
}

/** Require a non-deleted session and expose the typed user to downstream routes. */
export const requireUser: MiddlewareHandler<ApiHonoEnv> = async (c, next) => {
  const session = await resolveUser(c)
  if (!session) return unauthorized()
  c.set("user", session.user)
  c.set("agentPrincipal", cookiePrincipal(session.user))
  const requestContext = c.get("requestContext")
  if (requestContext) requestContext.principal = session.user
  await next()
}

/** Resolve a user when present, but never block public routes on auth failure. */
export const optionalUser: MiddlewareHandler<ApiHonoEnv> = async (c, next) => {
  const user = (await resolveUser(c))?.user ?? null
  c.set("user", user)
  c.set("agentPrincipal", user ? cookiePrincipal(user) : null)
  const requestContext = c.get("requestContext")
  if (requestContext) requestContext.principal = user
  await next()
}
