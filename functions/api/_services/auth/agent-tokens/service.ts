import { agentCredentialSchema } from "@underleaf/contracts/auth/agent"
import { z } from "zod"
import {
  ACCESS_TOKEN_TTL_SECONDS,
  DEVICE_POLL_INTERVAL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  deriveSecret,
  hashSecret,
  isTokenPepperConfigured,
  parseStoredScopes,
  tokenResponse,
  type AgentAuthEnv,
  type AgentGrantRow,
  type AgentTokenResponse,
  type DeviceAuthorizationRow,
} from "../../../auth/agent-service"
import type { User } from "../../../utils/auth"
import type { Logger } from "../../../utils/logger"
import { getCorsHeaders, json } from "../../../utils/response"
import { isRateLimited } from "../../../utils/rate-limit"
import { clientIp, errorResponse, noStore } from "../../../auth/agent-http"

type Env = AgentAuthEnv

const tokenRequestSchema = z.discriminatedUnion("grantType", [
  z.object({ grantType: z.literal("device_code"), deviceCode: z.string().min(40).max(128) }).strict(),
  z.object({
    grantType: z.literal("refresh_token"),
    refreshToken: z.string().regex(/^urt_[A-Za-z0-9_-]{40,100}$/),
    requestId: z.string().trim().min(16).max(128).regex(/^[A-Za-z0-9._~-]+$/),
  }).strict(),
])

interface DeviceLookupRow extends DeviceAuthorizationRow {
  grant_name: string
  grant_scopes_json: string
  grant_created_at: number
  grant_last_used_at: number | null
  grant_revoked_at: number | null
  user_email: string
  user_name: string | null
  user_avatar_url: string | null
  user_plan: string
  user_dodo_customer_id: string | null
  user_created_at: number
  user_updated_at: number
  user_whitelisted: number
  user_invited_by: string | null
  user_onboarding_completed_at: number | null
}

interface RefreshLookupRow {
  token_hash: string
  grant_id: string
  user_id: string
  family_id: string
  expires_at: number
  consumed_at: number | null
  grant_name: string
  scopes_json: string
  grant_revoked_at: number | null
  user_deleted_at: number | null
  user_email: string
  user_name: string | null
  user_avatar_url: string | null
  user_plan: string
  user_dodo_customer_id: string | null
  user_created_at: number
  user_updated_at: number
  user_whitelisted: number
  user_invited_by: string | null
  user_onboarding_completed_at: number | null
}

interface RotationRow {
  access_token_hash: string
  refresh_token_hash: string
  access_expires_at: number
  refresh_expires_at: number
  rotation_created_at: number
  grant_id: string
  user_id: string
  family_id: string
  grant_name: string
  scopes_json: string
  user_email: string
  user_name: string | null
}

function parseJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null)
}

function credentialResponse(request: Request, credentials: AgentTokenResponse | null): Response {
  if (!credentials) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Unable to issue credentials")
  const parsed = agentCredentialSchema.safeParse(credentials)
  if (!parsed.success) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Unable to issue credentials")
  return noStore(json(parsed.data, 200, getCorsHeaders(request.headers.get("Origin"))))
}

function deviceUser(row: DeviceLookupRow): User | null {
  if (typeof row.user_id !== "string" || typeof row.user_email !== "string"
    || typeof row.user_plan !== "string" || typeof row.user_created_at !== "number"
    || typeof row.user_updated_at !== "number" || typeof row.user_whitelisted !== "number") return null
  return {
    id: row.user_id,
    email: row.user_email,
    name: row.user_name,
    avatar_url: row.user_avatar_url,
    plan: row.user_plan,
    dodo_customer_id: row.user_dodo_customer_id,
    created_at: row.user_created_at,
    updated_at: row.user_updated_at,
    whitelisted: row.user_whitelisted,
    invited_by: row.user_invited_by,
    onboarding_completed_at: row.user_onboarding_completed_at,
  }
}

function deviceGrant(row: DeviceLookupRow & { grant_id: string; user_id: string }): AgentGrantRow {
  return {
    id: row.grant_id,
    user_id: row.user_id ?? "",
    name: row.grant_name,
    scopes_json: row.grant_scopes_json,
    created_at: row.grant_created_at,
    last_used_at: row.grant_last_used_at,
    revoked_at: row.grant_revoked_at,
  }
}

function hasDeviceGrant(row: DeviceLookupRow): row is DeviceLookupRow & { grant_id: string; user_id: string } {
  return typeof row.grant_id === "string" && typeof row.user_id === "string"
}

async function loadDeviceAuthorization(env: Env, hash: string, now: number): Promise<DeviceLookupRow | null> {
  return env.DB.prepare(
    `SELECT d.device_code_hash, d.user_code, d.client_name, d.requested_scopes_json, d.granted_scopes_json,
            d.status, d.user_id, d.grant_id, d.created_at, d.expires_at, d.approved_at, d.token_issued_at,
            g.name AS grant_name, g.scopes_json AS grant_scopes_json,
            g.created_at AS grant_created_at, g.last_used_at AS grant_last_used_at,
            g.revoked_at AS grant_revoked_at,
            u.email AS user_email, u.name AS user_name, u.avatar_url AS user_avatar_url,
            u.plan AS user_plan, u.dodo_customer_id AS user_dodo_customer_id,
            u.created_at AS user_created_at, u.updated_at AS user_updated_at,
            u.whitelisted AS user_whitelisted, u.invited_by AS user_invited_by,
            u.onboarding_completed_at AS user_onboarding_completed_at
     FROM agent_device_authorizations d
     JOIN agent_grants g ON g.id = d.grant_id AND g.user_id = d.user_id
     JOIN users u ON u.id = d.user_id
     WHERE d.device_code_hash = ? AND d.expires_at > ? AND g.revoked_at IS NULL AND u.deleted_at IS NULL`,
  ).bind(hash, now).first<DeviceLookupRow>()
}

async function issueFromDeviceCode(request: Request, env: Env, deviceCode: string): Promise<Response> {
  const now = Date.now()
  const hash = await hashSecret(deviceCode)
  const row = await env.DB.prepare(
    `SELECT device_code_hash, user_code, client_name, requested_scopes_json, granted_scopes_json,
            status, user_id, grant_id, created_at, expires_at, approved_at, token_issued_at,
            last_polled_at, poll_interval
     FROM agent_device_authorizations WHERE device_code_hash = ?`,
  ).bind(hash).first<DeviceAuthorizationRow & { last_polled_at: number | null; poll_interval: number }>()
  if (!row || row.expires_at <= now) return errorResponse(request, 400, "EXPIRED_TOKEN", "Device code has expired")
  if (row.status === "denied") return errorResponse(request, 400, "ACCESS_DENIED", "Authorization was denied")
  if (row.status === "pending") {
    const interval = Math.max(DEVICE_POLL_INTERVAL_SECONDS, Math.min(30, row.poll_interval ?? DEVICE_POLL_INTERVAL_SECONDS))
    if (row.last_polled_at !== null && now - row.last_polled_at < interval * 1000) {
      const nextInterval = Math.min(30, interval + DEVICE_POLL_INTERVAL_SECONDS)
      await env.DB.prepare(
        "UPDATE agent_device_authorizations SET poll_interval = ? WHERE device_code_hash = ? AND status = 'pending' AND last_polled_at = ?",
      ).bind(nextInterval, hash, row.last_polled_at).run()
      return errorResponse(request, 400, "SLOW_DOWN", "Poll interval is too short", { interval: nextInterval })
    }
    const claimed = await env.DB.prepare(
      `UPDATE agent_device_authorizations SET last_polled_at = ?
       WHERE device_code_hash = ? AND status = 'pending' AND expires_at > ?
         AND (last_polled_at IS NULL OR last_polled_at <= ?)`,
    ).bind(now, hash, now, now - interval * 1000).run()
    if ((claimed.meta.changes ?? 0) !== 1) {
      return errorResponse(request, 400, "SLOW_DOWN", "Poll interval is too short", { interval: Math.min(30, interval + DEVICE_POLL_INTERVAL_SECONDS) })
    }
    return errorResponse(request, 400, "AUTHORIZATION_PENDING", "Authorization is still pending", { interval })
  }

  if (!isTokenPepperConfigured(env)) return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Token issuance is unavailable")
  const active = await loadDeviceAuthorization(env, hash, now)
  if (!active || !hasDeviceGrant(active)) return errorResponse(request, 400, "INVALID_GRANT", "Device authorization is no longer valid")
  const grant = deviceGrant(active)
  const user = deviceUser(active)
  if (!user || grant.revoked_at !== null || !parseStoredScopes(grant.scopes_json)) {
    return errorResponse(request, 503, "AUTH_DATA_INVALID", "Grant data is invalid")
  }

  const accessToken = await deriveSecret(env, "access-device", `${hash}:${grant.id}`)
  const refreshToken = await deriveSecret(env, "refresh-device", `${hash}:${grant.id}`)
  const accessHash = await hashSecret(accessToken)
  const refreshHash = await hashSecret(refreshToken)
  const issuedAt = active.token_issued_at ?? now
  const accessExpiresAt = issuedAt + ACCESS_TOKEN_TTL_SECONDS * 1000
  const refreshExpiresAt = issuedAt + REFRESH_TOKEN_TTL_SECONDS * 1000
  if (accessExpiresAt <= now) return errorResponse(request, 400, "INVALID_GRANT", "Device authorization must be restarted")

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE agent_device_authorizations SET status = 'exchanged', token_issued_at = COALESCE(token_issued_at, ?)
       WHERE device_code_hash = ? AND status IN ('approved', 'exchanged') AND expires_at > ?`,
    ).bind(now, hash, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO agent_access_tokens (token_hash, grant_id, user_id, created_at, expires_at, last_used_at)
       SELECT ?, ?, ?, ?, ?, NULL WHERE EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND revoked_at IS NULL)`,
    ).bind(accessHash, grant.id, user.id, issuedAt, accessExpiresAt, grant.id),
    env.DB.prepare(
      `INSERT OR IGNORE INTO agent_refresh_tokens (token_hash, grant_id, user_id, family_id, created_at, expires_at)
       SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND revoked_at IS NULL)`,
    ).bind(refreshHash, grant.id, user.id, grant.id, issuedAt, refreshExpiresAt, grant.id),
  ])

  const stored = await env.DB.prepare(
    `SELECT r.expires_at FROM agent_refresh_tokens r
     JOIN agent_grants g ON g.id = r.grant_id AND g.revoked_at IS NULL
     JOIN users u ON u.id = r.user_id AND u.deleted_at IS NULL
     WHERE r.token_hash = ? AND r.consumed_at IS NULL AND r.expires_at > ?`,
  ).bind(refreshHash, now).first<{ expires_at: number }>()
  const access = await env.DB.prepare(
    `SELECT expires_at, created_at FROM agent_access_tokens WHERE token_hash = ? AND expires_at > ?`,
  ).bind(accessHash, now).first<{ expires_at: number; created_at: number }>()
  if (!stored || !access) return errorResponse(request, 400, "INVALID_GRANT", "Device authorization is no longer valid")
  return credentialResponse(request, tokenResponse({
    accessToken,
    refreshToken,
    accessExpiresAt: access.expires_at,
    issuedAt: access.created_at,
    grant,
    user,
  }))
}

function rotationQuery(env: Env, refreshHash: string, requestId: string) {
  return env.DB.prepare(
    `SELECT r.access_token_hash, r.refresh_token_hash, r.access_expires_at, r.refresh_expires_at,
            r.created_at AS rotation_created_at,
            t.grant_id, t.user_id, t.family_id, g.name AS grant_name, g.scopes_json,
            u.email AS user_email, u.name AS user_name
     FROM agent_refresh_rotations r
     JOIN agent_refresh_tokens t ON t.token_hash = r.consumed_token_hash
     JOIN agent_grants g ON g.id = t.grant_id AND g.revoked_at IS NULL
     JOIN users u ON u.id = t.user_id AND u.deleted_at IS NULL
     WHERE r.consumed_token_hash = ? AND r.request_id = ?`,
  ).bind(refreshHash, requestId).first<RotationRow>()
}

async function issueFromRefresh(request: Request, env: Env, refreshToken: string, requestId: string): Promise<Response> {
  if (!isTokenPepperConfigured(env)) return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Token issuance is unavailable")
  const now = Date.now()
  const oldHash = await hashSecret(refreshToken)
  let existing = await rotationQuery(env, oldHash, requestId)
  if (!existing) {
    const current = await env.DB.prepare(
      `SELECT t.token_hash, t.grant_id, t.user_id, t.family_id, t.expires_at, t.consumed_at,
              g.name AS grant_name, g.scopes_json, g.revoked_at AS grant_revoked_at,
              u.deleted_at AS user_deleted_at, u.email AS user_email, u.name AS user_name,
              u.avatar_url AS user_avatar_url, u.plan AS user_plan, u.dodo_customer_id AS user_dodo_customer_id,
              u.created_at AS user_created_at, u.updated_at AS user_updated_at, u.whitelisted AS user_whitelisted,
              u.invited_by AS user_invited_by, u.onboarding_completed_at AS user_onboarding_completed_at
       FROM agent_refresh_tokens t JOIN agent_grants g ON g.id = t.grant_id
       JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`,
    ).bind(oldHash).first<RefreshLookupRow>()
    if (!current || current.expires_at <= now || current.grant_revoked_at !== null || current.user_deleted_at !== null) {
      return errorResponse(request, 400, "INVALID_GRANT", "Refresh credential is invalid or expired")
    }
    if (current.consumed_at !== null) {
      await env.DB.prepare("UPDATE agent_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
        .bind(now, current.grant_id).run()
      return errorResponse(request, 400, "INVALID_GRANT", "Refresh credential reuse was detected")
    }
    if (!parseStoredScopes(current.scopes_json)) return errorResponse(request, 503, "AUTH_DATA_INVALID", "Grant data is invalid")

    const accessToken = await deriveSecret(env, "access-refresh", `${refreshToken}:${requestId}`)
    const nextRefreshToken = await deriveSecret(env, "refresh-refresh", `${refreshToken}:${requestId}`)
    const accessHash = await hashSecret(accessToken)
    const nextRefreshHash = await hashSecret(nextRefreshToken)
    const accessExpiresAt = now + ACCESS_TOKEN_TTL_SECONDS * 1000
    const refreshExpiresAt = Math.min(current.expires_at, now + REFRESH_TOKEN_TTL_SECONDS * 1000)

    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO agent_refresh_rotations
           (consumed_token_hash, request_id, access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM agent_refresh_tokens WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?)
           AND EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND revoked_at IS NULL)`,
      ).bind(oldHash, requestId, accessHash, nextRefreshHash, accessExpiresAt, refreshExpiresAt, now, oldHash, now, current.grant_id),
      env.DB.prepare(
        `UPDATE agent_refresh_tokens SET consumed_at = ?, replacement_token_hash = ?
         WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?
           AND EXISTS (SELECT 1 FROM agent_refresh_rotations WHERE consumed_token_hash = ? AND request_id = ?)`,
      ).bind(now, nextRefreshHash, oldHash, now, oldHash, requestId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO agent_access_tokens (token_hash, grant_id, user_id, created_at, expires_at, last_used_at)
         SELECT ?, ?, ?, ?, ?, NULL
         WHERE EXISTS (SELECT 1 FROM agent_refresh_rotations WHERE consumed_token_hash = ? AND request_id = ?)
           AND EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND revoked_at IS NULL)`,
      ).bind(accessHash, current.grant_id, current.user_id, now, accessExpiresAt, oldHash, requestId, current.grant_id),
      env.DB.prepare(
        `INSERT OR IGNORE INTO agent_refresh_tokens (token_hash, grant_id, user_id, family_id, created_at, expires_at)
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM agent_refresh_rotations WHERE consumed_token_hash = ? AND request_id = ?)
           AND EXISTS (SELECT 1 FROM agent_grants WHERE id = ? AND revoked_at IS NULL)`,
      ).bind(nextRefreshHash, current.grant_id, current.user_id, current.family_id, now, refreshExpiresAt, oldHash, requestId, current.grant_id),
    ])
    existing = await rotationQuery(env, oldHash, requestId)
    if (!existing) {
      const consumed = await env.DB.prepare("SELECT consumed_at FROM agent_refresh_tokens WHERE token_hash = ?")
        .bind(oldHash).first<{ consumed_at: number | null }>()
      if (consumed?.consumed_at !== null && consumed?.consumed_at !== undefined) {
        await env.DB.prepare("UPDATE agent_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
          .bind(now, current.grant_id).run()
      }
      return errorResponse(request, 400, "INVALID_GRANT", "Refresh credential is invalid or expired")
    }
  }

  if (!existing || existing.access_expires_at <= now || existing.refresh_expires_at <= now) {
    return errorResponse(request, 400, "INVALID_GRANT", "Refresh credential is invalid or expired")
  }
  const accessToken = await deriveSecret(env, "access-refresh", `${refreshToken}:${requestId}`)
  const nextRefreshToken = await deriveSecret(env, "refresh-refresh", `${refreshToken}:${requestId}`)
  if (await hashSecret(accessToken) !== existing.access_token_hash || await hashSecret(nextRefreshToken) !== existing.refresh_token_hash) {
    return errorResponse(request, 503, "AUTH_DATA_INVALID", "Refresh receipt is invalid")
  }
  const grant: AgentGrantRow = {
    id: existing.grant_id,
    user_id: existing.user_id,
    name: existing.grant_name,
    scopes_json: existing.scopes_json,
    created_at: now,
    last_used_at: null,
    revoked_at: null,
  }
  const user: Pick<User, "id" | "email" | "name"> = { id: existing.user_id, email: existing.user_email, name: existing.user_name }
  return credentialResponse(request, tokenResponse({
    accessToken,
    refreshToken: nextRefreshToken,
    accessExpiresAt: existing.access_expires_at,
    issuedAt: existing.rotation_created_at,
    grant,
    user,
  }))
}

export async function handleDeviceToken(request: Request, env: Env, logger?: Logger): Promise<Response> {
  const limited = await isRateLimited(env.DB, clientIp(request), 60, 60, "agent-token")
  if (limited.limited) return errorResponse(request, 429, "RATE_LIMITED", "Too many token requests", { retryAfter: limited.retryAfter })
  const parsed = tokenRequestSchema.safeParse(await parseJson(request))
  // Do not echo schema issues here: validators can include rejected input,
  // and token values must never be reflected to callers or logs.
  if (!parsed.success) return errorResponse(request, 400, "INVALID_REQUEST", "Invalid token request")
  try {
    return parsed.data.grantType === "device_code"
      ? await issueFromDeviceCode(request, env, parsed.data.deviceCode)
      : await issueFromRefresh(request, env, parsed.data.refreshToken, parsed.data.requestId)
  } catch (error) {
    logger?.error("Agent token request failed", { grantType: parsed.data.grantType, error })
    return errorResponse(request, 503, "AUTH_UNAVAILABLE", "Token service is unavailable")
  }
}
