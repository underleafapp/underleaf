import {
  AGENT_SCOPES,
  agentGrantsSchema,
  agentScopeSchema,
  deviceAuthorizationDetailsSchema,
  deviceAuthorizationSchema,
  deviceDecisionSchema,
  agentRevokeSchema,
} from "@underleaf/contracts/auth/agent"
import { z } from "zod"
import {
  DEVICE_AUTHORIZATION_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  hashSecret,
  normalizeUserCode,
  parseStoredScopes,
  randomSecret,
  randomUserCode,
  type AgentAuthEnv,
  type AgentGrantRow,
  type DeviceAuthorizationRow,
} from "../../../auth/agent-service"
import type { User } from "../../../utils/auth"
import type { AgentActor } from "../../../auth/agent-service"
import type { Logger } from "../../../utils/logger"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { clientIp, errorResponse, noStore, trustedBrowserMutation } from "../../../auth/agent-http"

type Env = AgentAuthEnv & { FRONTEND_URL?: string }
type SessionUser = { user: User; actor?: AgentActor }

const createAuthorizationSchema = z.object({
  clientName: z.string().trim().min(1).max(80).default("Underleaf CLI"),
  scopes: z.array(agentScopeSchema).min(1).max(AGENT_SCOPES.length),
}).strict().superRefine((value, context) => {
  if (new Set(value.scopes).size !== value.scopes.length) {
    context.addIssue({ code: "custom", path: ["scopes"], message: "Scopes must be unique" })
  }
})

const decisionRequestSchema = z.object({
  approved: z.boolean(),
  scopes: z.array(agentScopeSchema).min(1).max(AGENT_SCOPES.length).optional(),
}).strict()

function parseJson(value: unknown): Promise<unknown> {
  if (!value || typeof value !== "object" || !("json" in value)) return Promise.resolve(null)
  return (value as { json(): Promise<unknown> }).json().catch(() => null)
}

function verificationUrls(env: Env, request: Request, userCode: string): { base: string; complete: string } | null {
  try {
    const configured = env.FRONTEND_URL || new URL(request.url).origin
    const url = new URL(configured)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null
    const origin = url.origin
    const base = new URL("/auth/device", origin)
    const complete = new URL(base)
    complete.searchParams.set("code", userCode)
    return { base: base.toString(), complete: complete.toString() }
  } catch {
    return null
  }
}

function userCodeFromRequest(request: Request): string | null {
  const segments = new URL(request.url).pathname.split("/").filter(Boolean)
  const finalSegment = segments.at(-1)
  const raw = finalSegment === "decision" ? segments.at(-2) ?? "" : finalSegment ?? ""
  try {
    return normalizeUserCode(decodeURIComponent(raw))
  } catch {
    return null
  }
}

export async function handleDeviceAuthorizationCreate(request: Request, env: Env, logger?: Logger): Promise<Response> {
  const limited = await isRateLimited(env.DB, clientIp(request), 12, 60, "agent-device-create")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many authorization requests", { retryAfter: limited.retryAfter })

  const body = await parseJson(request)
  const parsed = createAuthorizationSchema.safeParse(body)
  if (!parsed.success) return errorResponse(request, 400, "INVALID_REQUEST", "Invalid device authorization request", { details: parsed.error.issues })
  const urls = verificationUrls(env, request, "")
  if (!urls) return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Device authorization is unavailable")

  const now = Date.now()
  const deviceCode = randomSecret("udc")
  const deviceHash = await hashSecret(deviceCode)
  const expiresAt = now + DEVICE_AUTHORIZATION_TTL_SECONDS * 1000
  const scopesJson = JSON.stringify(parsed.data.scopes)

  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const userCode = randomUserCode()
      const links = verificationUrls(env, request, userCode)
      if (!links) break
      try {
        await env.DB.prepare(
          `INSERT INTO agent_device_authorizations
             (device_code_hash, user_code, client_name, requested_scopes_json, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
        ).bind(deviceHash, userCode, parsed.data.clientName, scopesJson, now, expiresAt).run()
        const response = deviceAuthorizationSchema.parse({
          deviceCode,
          userCode,
          verificationUri: links.base,
          verificationUriComplete: links.complete,
          expiresIn: DEVICE_AUTHORIZATION_TTL_SECONDS,
          interval: DEVICE_POLL_INTERVAL_SECONDS,
        })
        return noStore(json(response, 200, getCorsHeaders(request.headers.get("Origin"))))
      } catch (error) {
        if (attempt === 3) throw error
      }
    }
    return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Device authorization is unavailable")
  } catch (error) {
    logger?.error("Failed to create device authorization", { error })
    return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Device authorization is unavailable")
  }
}

export async function handleDeviceAuthorizationDetails(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const code = userCodeFromRequest(request)
  if (!code) return errorResponse(request, 400, "INVALID_USER_CODE", "Enter a valid device code")
  const limited = await isRateLimited(env.DB, sessionUser.user.id, 30, 60, "agent-device-details")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many requests", { retryAfter: limited.retryAfter })

  const row = await env.DB.prepare(
    `SELECT user_code, client_name, requested_scopes_json, status, expires_at
     FROM agent_device_authorizations WHERE user_code = ?`,
  ).bind(code).first<Pick<DeviceAuthorizationRow, "user_code" | "client_name" | "requested_scopes_json" | "status" | "expires_at">>()
  if (!row || row.expires_at <= Date.now()) return errorResponse(request, 410, "EXPIRED_TOKEN", "This device authorization has expired")
  if (row.status === "denied") return errorResponse(request, 410, "ACCESS_DENIED", "This device authorization was denied")
  const scopes = parseStoredScopes(row.requested_scopes_json)
  if (!scopes) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Device authorization data is invalid")
  const status = row.status === "pending" ? "pending" : "approved"
  const response = deviceAuthorizationDetailsSchema.parse({
    authorization: { userCode: row.user_code, clientName: row.client_name, scopes, expiresAt: row.expires_at, status },
  })
  return noStore(json(response, 200, getCorsHeaders(request.headers.get("Origin"))))
}

export async function handleDeviceAuthorizationDecision(
  request: Request,
  env: Env,
  sessionUser: SessionUser | null,
  logger?: Logger,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  if (!trustedBrowserMutation(request)) return errorResponse(request, 403, "ORIGIN_DENIED", "A trusted browser origin is required")
  const code = userCodeFromRequest(request)
  if (!code) return errorResponse(request, 400, "INVALID_USER_CODE", "Enter a valid device code")
  const limited = await isRateLimited(env.DB, sessionUser.user.id, 20, 60, "agent-device-decision")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many authorization decisions", { retryAfter: limited.retryAfter })
  const body = await parseJson(request)
  const parsed = decisionRequestSchema.safeParse(body)
  if (!parsed.success) return errorResponse(request, 400, "INVALID_REQUEST", "Invalid authorization decision", { details: parsed.error.issues })

  const now = Date.now()
  try {
    const existing = await env.DB.prepare(
      `SELECT user_code, requested_scopes_json, status, user_id, expires_at
       FROM agent_device_authorizations WHERE user_code = ?`,
    ).bind(code).first<Pick<DeviceAuthorizationRow, "user_code" | "requested_scopes_json" | "status" | "user_id" | "expires_at">>()
    if (!existing || existing.expires_at <= now) return errorResponse(request, 410, "EXPIRED_TOKEN", "This device authorization has expired")
    if (existing.status !== "pending") {
      if (existing.user_id === sessionUser.user.id && (existing.status === "approved" || existing.status === "exchanged")) {
        return noStore(json(deviceDecisionSchema.parse({ status: "approved" }), 200, getCorsHeaders(request.headers.get("Origin"))))
      }
      return errorResponse(request, 409, "AUTHORIZATION_ALREADY_DECIDED", "This device authorization has already been decided")
    }
    const requested = parseStoredScopes(existing.requested_scopes_json)
    if (!requested) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Device authorization data is invalid")
    const selected = parsed.data.scopes ?? requested
    if (!selected.length || selected.some((scope) => !requested.includes(scope))) {
      return errorResponse(request, 400, "INVALID_SCOPES", "Granted scopes must be selected from the requested scopes")
    }
    if (!parsed.data.approved) {
      const result = await env.DB.prepare(
        `UPDATE agent_device_authorizations SET status = 'denied', user_id = ?, approved_at = ?
         WHERE user_code = ? AND status = 'pending' AND expires_at > ?`,
      ).bind(sessionUser.user.id, now, code, now).run()
      if ((result.meta.changes ?? 0) !== 1) return errorResponse(request, 409, "AUTHORIZATION_ALREADY_DECIDED", "This device authorization has already been decided")
      return noStore(json(deviceDecisionSchema.parse({ status: "denied" }), 200, getCorsHeaders(request.headers.get("Origin"))))
    }

    const grantId = crypto.randomUUID()
    const grantName = await env.DB.prepare("SELECT client_name FROM agent_device_authorizations WHERE user_code = ?")
      .bind(code).first<{ client_name: string }>()
    if (!grantName) return errorResponse(request, 410, "EXPIRED_TOKEN", "This device authorization has expired")
    const batch = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO agent_grants (id, user_id, name, scopes_json, created_at)
         SELECT ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM agent_device_authorizations WHERE user_code = ? AND status = 'pending' AND expires_at > ?)`,
      ).bind(grantId, sessionUser.user.id, grantName.client_name, JSON.stringify(selected), now, code, now),
      env.DB.prepare(
        `UPDATE agent_device_authorizations SET status = 'approved', user_id = ?, grant_id = ?, granted_scopes_json = ?, approved_at = ?
         WHERE user_code = ? AND status = 'pending' AND expires_at > ?
           AND EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND user_id = ?)`,
      ).bind(sessionUser.user.id, grantId, JSON.stringify(selected), now, code, now, grantId, sessionUser.user.id),
    ])
    if ((batch[0]?.meta.changes ?? 0) !== 1 || (batch[1]?.meta.changes ?? 0) !== 1) {
      logger?.warn("Device authorization decision did not win")
      return errorResponse(request, 409, "AUTHORIZATION_ALREADY_DECIDED", "This device authorization has already been decided")
    }
    return noStore(json(deviceDecisionSchema.parse({ status: "approved" }), 200, getCorsHeaders(request.headers.get("Origin"))))
  } catch (error) {
    logger?.error("Failed to save device authorization decision", { error })
    return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Unable to save authorization decision")
  }
}

export async function handleAgentGrantList(request: Request, env: Env, sessionUser: SessionUser | null): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  const limited = await isRateLimited(env.DB, sessionUser.user.id, 120, 60, "agent-grants")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many grant requests", { retryAfter: limited.retryAfter })
  const rows = await env.DB.prepare(
    `SELECT id, name, scopes_json, created_at, last_used_at, revoked_at
     FROM agent_grants WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
  ).bind(sessionUser.user.id).all<AgentGrantRow>()
  const grants = (rows.results ?? []).flatMap((row) => {
    const scopes = parseStoredScopes(row.scopes_json)
    return scopes ? [{ id: row.id, name: row.name, scopes, createdAt: row.created_at, lastUsedAt: row.last_used_at ?? null, revokedAt: row.revoked_at ?? null }] : []
  })
  const parsed = agentGrantsSchema.safeParse({ grants })
  if (!parsed.success) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Grant data is invalid")
  return noStore(json(parsed.data, 200, getCorsHeaders(request.headers.get("Origin"))))
}

export async function handleAgentGrantRevoke(
  request: Request,
  env: Env,
  grantId: string | undefined,
  sessionUser: SessionUser | null,
): Promise<Response> {
  if (!sessionUser) return errorResponse(request, 401, "ACCOUNT_REQUIRED", "Authentication required")
  if (!grantId || grantId.length > 128) return errorResponse(request, 400, "INVALID_GRANT_ID", "Invalid grant id")
  if (sessionUser.actor?.type === "agent") {
    if (sessionUser.actor.grantId !== grantId) return errorResponse(request, 403, "AGENT_SCOPE_DENIED", "An agent can revoke only its own grant")
  } else if (!trustedBrowserMutation(request)) {
    return errorResponse(request, 403, "ORIGIN_DENIED", "A trusted browser origin is required")
  }
  const limited = await isRateLimited(env.DB, sessionUser.user.id, 30, 60, "agent-grant-revoke")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many grant changes", { retryAfter: limited.retryAfter })
  const now = Date.now()
  const result = await env.DB.prepare(
    "UPDATE agent_grants SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
  ).bind(now, grantId, sessionUser.user.id).run()
  if ((result.meta.changes ?? 0) === 0) {
    const existing = await env.DB.prepare("SELECT revoked_at FROM agent_grants WHERE id = ? AND user_id = ?")
      .bind(grantId, sessionUser.user.id).first<{ revoked_at: number | null }>()
    if (!existing) return errorResponse(request, 404, "GRANT_NOT_FOUND", "Grant not found")
  }
  return noStore(json(agentRevokeSchema.parse({ revoked: true }), 200, getCorsHeaders(request.headers.get("Origin"))))
}
