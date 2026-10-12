import { AGENT_SCOPES, agentScopeSchema, type AgentScope } from "@underleaf/contracts/auth/agent"
import type { User } from "../utils/auth"
import type { ApiEnv } from "../types/environment"

export const DEVICE_AUTHORIZATION_TTL_SECONDS = 600
export const DEVICE_POLL_INTERVAL_SECONDS = 5
export const ACCESS_TOKEN_TTL_SECONDS = 900
export const REFRESH_TOKEN_TTL_SECONDS = 90 * 24 * 60 * 60
export const AGENT_CHANGE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000

const USER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const TOKEN_PEPPER_MIN_LENGTH = 32

export interface AgentAuthEnv extends ApiEnv {
  AGENT_TOKEN_PEPPER?: string
}

export interface AgentActor {
  type: "user" | "agent"
  userId: string
  grantId?: string
  name?: string
}

export interface AgentPrincipal {
  user: User
  actor: AgentActor
  scopes: readonly AgentScope[] | null
}

export interface DeviceAuthorizationRow {
  device_code_hash: string
  user_code: string
  client_name: string
  requested_scopes_json: string
  granted_scopes_json: string | null
  status: "pending" | "approved" | "denied" | "exchanged"
  user_id: string | null
  grant_id: string | null
  created_at: number
  expires_at: number
  approved_at: number | null
  token_issued_at: number | null
}

export interface AgentGrantRow {
  id: string
  user_id: string
  name: string
  scopes_json: string
  created_at: number
  last_used_at: number | null
  revoked_at: number | null
}

export interface AgentTokenResponse {
  accessToken: string
  tokenType: "Bearer"
  expiresIn: number
  refreshToken: string
  scope: string
  grant: { id: string; name: string }
  user: { id: string; email: string; name: string | null }
}

export function parseScopes(value: unknown): AgentScope[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > AGENT_SCOPES.length) return null
  const scopes: AgentScope[] = []
  for (const entry of value) {
    const parsed = agentScopeSchema.safeParse(entry)
    if (!parsed.success || scopes.includes(parsed.data)) return null
    scopes.push(parsed.data)
  }
  return scopes
}

export function parseStoredScopes(value: string): AgentScope[] | null {
  try {
    return parseScopes(JSON.parse(value))
  } catch {
    return null
  }
}

export function normalizeUserCode(value: string): string | null {
  const code = value.toUpperCase().replaceAll("-", "")
  if (code.length !== 8 || [...code].some((character) => !USER_CODE_ALPHABET.includes(character))) return null
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

export function randomSecret(prefix: "udc" | "uat" | "urt"): string {
  return `${prefix}_${base64Url(crypto.getRandomValues(new Uint8Array(32)))}`
}

export function randomUserCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  const code = [...bytes].map((byte) => USER_CODE_ALPHABET[byte & 31]).join("")
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

export function isTokenPepperConfigured(env: AgentAuthEnv): boolean {
  return typeof env.AGENT_TOKEN_PEPPER === "string" && env.AGENT_TOKEN_PEPPER.length >= TOKEN_PEPPER_MIN_LENGTH
}

export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))
  return hex(new Uint8Array(digest))
}

/** PRF output lets a caller retry the same credential exchange without storing raw tokens. */
export async function deriveSecret(env: AgentAuthEnv, label: string, seed: string): Promise<string> {
  const pepper = env.AGENT_TOKEN_PEPPER
  if (!pepper || pepper.length < TOKEN_PEPPER_MIN_LENGTH) {
    throw new Error("Agent token signing secret is unavailable")
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const output = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${label}:${seed}`))
  return `${label.startsWith("access") ? "uat" : "urt"}_${base64Url(new Uint8Array(output))}`
}

export function base64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

function isUser(value: unknown): value is User {
  if (!value || typeof value !== "object") return false
  const user = value as Partial<User>
  return typeof user.id === "string" && typeof user.email === "string"
}

function parseUserRow(value: unknown): User | null {
  if (!isUser(value)) return null
  return value
}

export async function loadAgentPrincipalByToken(
  db: D1Database,
  rawToken: string,
  now = Date.now(),
): Promise<AgentPrincipal | null> {
  const tokenHash = await hashSecret(rawToken)
  const row = await db.prepare(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.plan, u.dodo_customer_id,
            u.created_at, u.updated_at, u.whitelisted, u.invited_by, u.onboarding_completed_at,
            g.id AS grant_id, g.name AS grant_name, g.scopes_json,
            a.expires_at AS token_expires_at, a.last_used_at AS token_last_used_at
     FROM agent_access_tokens a
     JOIN agent_grants g ON g.id = a.grant_id AND g.user_id = a.user_id
     JOIN users u ON u.id = a.user_id
     WHERE a.token_hash = ? AND a.expires_at > ? AND g.revoked_at IS NULL AND u.deleted_at IS NULL`,
  ).bind(tokenHash, now).first<Record<string, unknown>>()
  if (!row) return null

  const scopes = parseStoredScopes(String(row.scopes_json))
  const user = parseUserRow(row)
  if (!scopes || !user || typeof row.grant_id !== "string" || typeof row.grant_name !== "string") return null

  const lastUsedAt = typeof row.token_last_used_at === "number" ? row.token_last_used_at : null
  if (lastUsedAt === null || now - lastUsedAt >= 60_000) {
    await db.batch([
      db.prepare("UPDATE agent_access_tokens SET last_used_at = ? WHERE token_hash = ? AND (last_used_at IS NULL OR last_used_at <= ?)")
        .bind(now, tokenHash, now - 60_000),
      db.prepare("UPDATE agent_grants SET last_used_at = ? WHERE id = ? AND revoked_at IS NULL AND (last_used_at IS NULL OR last_used_at <= ?)")
        .bind(now, row.grant_id, now - 60_000),
    ])
  }

  return {
    user,
    actor: { type: "agent", userId: user.id, grantId: row.grant_id, name: row.grant_name },
    scopes,
  }
}

export function cookiePrincipal(user: User): AgentPrincipal {
  return { user, actor: { type: "user", userId: user.id, name: user.name ?? undefined }, scopes: null }
}

export function principalAllows(principal: AgentPrincipal, required: readonly AgentScope[]): boolean {
  return principal.scopes === null || required.every((scope) => principal.scopes?.includes(scope))
}

export function tokenResponse(input: {
  accessToken: string
  refreshToken: string
  accessExpiresAt: number
  issuedAt: number
  grant: Pick<AgentGrantRow, "id" | "name" | "scopes_json">
  user: Pick<User, "id" | "email" | "name">
}): AgentTokenResponse | null {
  const scopes = parseStoredScopes(input.grant.scopes_json)
  if (!scopes) return null
  return {
    accessToken: input.accessToken,
    tokenType: "Bearer",
    // Keep replayed device exchanges and refresh rotations byte-for-byte stable.
    // Expiry enforcement still uses the absolute timestamp stored with the token.
    expiresIn: Math.max(1, Math.floor((input.accessExpiresAt - input.issuedAt) / 1_000)),
    refreshToken: input.refreshToken,
    scope: scopes.join(" "),
    grant: { id: input.grant.id, name: input.grant.name },
    user: { id: input.user.id, email: input.user.email, name: input.user.name },
  }
}
