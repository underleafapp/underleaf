import type { MiddlewareHandler } from "hono"
import { loadAgentPrincipalByToken, principalAllows } from "../auth/agent-service"
import type { AgentScope } from "@underleaf/contracts/auth/agent"
import type { ApiHonoEnv } from "../types/hono"
import { problem, unauthorized } from "../utils/response"
import { databaseBinding } from "../utils/bindings"

type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

function exactPath(path: string, pattern: RegExp, method: ApiMethod, currentMethod: string): boolean {
  return currentMethod === method && pattern.test(path)
}

async function requiredScopes(c: Parameters<MiddlewareHandler<ApiHonoEnv>>[0]): Promise<AgentScope[] | null> {
  const path = c.req.path
  const method = c.req.method as ApiMethod

  if (exactPath(path, /^\/api\/agent\/capabilities$/, "GET", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/agent\/documents$/, "GET", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/agent\/documents$/, "POST", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/agent\/documents\/[^/]+\/(?:rename|duplicate|star)$/, "POST", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/agent\/documents\/[^/]+\/(?:trash|restore)$/, "POST", method)) return ["documents:delete"]
  if (exactPath(path, /^\/api\/agent\/documents\/[^/]+$/, "GET", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/agent\/documents\/[^/]+$/, "DELETE", method)) return ["documents:delete"]
  if (exactPath(path, /^\/api\/agent\/documents\/[^/]+\/operations$/, "POST", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/agent\/operations\/[^/]+$/, "GET", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/changes$/, "GET", method)) return ["documents:read"]
  // Local-file sessions: the CLI starts a room, connects as the file bridge and ends it.
  if (exactPath(path, /^\/api\/live\/sessions$/, "POST", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/live\/sessions\/[^/]+\/connect$/, "GET", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/live\/sessions\/[^/]+$/, "DELETE", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/auth\/me$/, "GET", method)) return ["account:read"]
  if (exactPath(path, /^\/api\/usage\/history$/, "GET", method)) return ["account:read"]
  // A token may revoke only its own grant so CLI logout can invalidate a
  // credential without opening account-wide grant management to bearer auth.
  if (exactPath(path, /^\/api\/auth\/agent-grants\/[^/]+$/, "DELETE", method)) return []

  if (exactPath(path, /^\/api\/drafts$/, "GET", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/drafts$/, "DELETE", method)) return ["documents:delete"]
  if (exactPath(path, /^\/api\/drafts\/metadata$/, "PATCH", method)) {
    try {
      const body: unknown = await c.req.raw.clone().json()
      const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {}
      const scopes: AgentScope[] = []
      if (record.starred !== undefined) scopes.push("documents:write")
      if (record.trashed !== undefined) scopes.push("documents:delete")
      return scopes.length ? scopes : ["documents:write", "documents:delete"]
    } catch {
      return ["documents:write", "documents:delete"]
    }
  }
  if (exactPath(path, /^\/api\/drafts\/[^/]+\/snapshots$/, "GET", method)) return ["history:read"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+\/versions$/, "GET", method)) return ["history:read"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+\/versions\/\d+$/, "GET", method)) return ["history:read"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+\/snapshots$/, "POST", method)) return ["history:write"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+\/snapshots$/, "DELETE", method)) return ["history:write"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+$/, "GET", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+$/, "PUT", method)) return ["documents:write"]
  if (exactPath(path, /^\/api\/drafts\/[^/]+$/, "DELETE", method)) return ["documents:delete"]

  if (exactPath(path, /^\/api\/uploads\/[^/]+$/, "GET", method)) return ["assets:read"]
  if (exactPath(path, /^\/api\/uploads\/[^/]+$/, "PUT", method)) return ["assets:write"]
  if (exactPath(path, /^\/api\/templates$/, "GET", method)) return ["templates:read"]
  if (exactPath(path, /^\/api\/templates$/, "POST", method)) return ["templates:write"]
  if (exactPath(path, /^\/api\/templates\/[^/]+$/, "DELETE", method)) return ["templates:write"]
  if (exactPath(path, /^\/api\/templates\/marketplace$/, "GET", method)) return ["templates:read"]
  if (exactPath(path, /^\/api\/templates\/marketplace$/, "POST", method)) return ["templates:publish"]
  if (exactPath(path, /^\/api\/templates\/marketplace\/[^/]+\/upvote$/, "POST", method)) return ["templates:write"]
  if (exactPath(path, /^\/api\/templates\/marketplace\/[^/]+$/, "GET", method)) return ["templates:read"]
  if (exactPath(path, /^\/api\/templates\/marketplace\/[^/]+$/, "PUT", method)) return ["templates:publish"]
  if (exactPath(path, /^\/api\/templates\/marketplace\/[^/]+$/, "DELETE", method)) return ["templates:publish"]

  if (exactPath(path, /^\/api\/(?:inline-ai|fix-with-ai|ocr|title)$/, "POST", method)) return ["ai:execute"]
  if (exactPath(path, /^\/api\/exports\/docx$/, "POST", method)) return ["documents:read"]
  if (exactPath(path, /^\/api\/exports\/check-docx$/, "POST", method)) return ["documents:read"]

  // Browser login, account/payment administration, telemetry and any route
  // without an explicit policy remain cookie-only.
  return null
}

function bearerToken(authorization: string): string | null {
  const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(authorization)
  return match?.[1] ?? null
}

/** Apply explicit least-privilege scopes before any legacy route can run. */
export const agentBearerAuth: MiddlewareHandler<ApiHonoEnv> = async (c, next) => {
  // CORS preflights do not authorize an API operation. The browser sends the
  // actual credentialed request only after receiving these headers.
  if (c.req.method === "OPTIONS") {
    await next()
    return
  }
  const authorization = c.req.header("Authorization")
  if (authorization === undefined) {
    await next()
    return
  }

  const scopes = await requiredScopes(c)
  if (!scopes) return problem("Bearer credentials are not allowed for this endpoint", 403, "AGENT_SCOPE_DENIED")
  const rawToken = bearerToken(authorization)
  const database = databaseBinding(c.env)
  if (!rawToken || !database) return unauthorized(undefined, "Invalid bearer credential")

  try {
    const principal = await loadAgentPrincipalByToken(database, rawToken)
    if (!principal) return unauthorized(undefined, "Invalid or expired bearer credential")
    const selfRevocation = /^\/api\/auth\/agent-grants\/([^/]+)$/.exec(c.req.path)
    if (selfRevocation && (c.req.method !== "DELETE" || principal.actor.grantId !== selfRevocation[1])) {
      return problem("An agent can revoke only its own grant", 403, "AGENT_SCOPE_DENIED")
    }
    if (!principalAllows(principal, scopes)) {
      return problem("The agent grant does not include the required scope", 403, "AGENT_SCOPE_DENIED", undefined, { requiredScopes: scopes })
    }

    c.set("agentPrincipal", principal)
    c.set("user", principal.user)
    const requestContext = c.get("requestContext")
    if (requestContext) requestContext.principal = principal.user
    const data = c.get("data")
    data.sessionUser = Promise.resolve({ user: principal.user, actor: principal.actor })
    await next()
  } catch {
    // Never include bearer values or token hashes in logs or error bodies.
    c.get("logger").error("Agent bearer authentication failed", { path: c.req.path })
    return problem("Authentication service unavailable", 503, "AUTH_UNAVAILABLE")
  }
}
