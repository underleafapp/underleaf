import { createSession } from "../utils/auth"

export const AUTH_STATE_PREFIX = "auth_state:"
export const DESKTOP_AUTH_TTL_MS = 2 * 60 * 1000

export interface StoredOAuthState {
  browserBinding: string
  desktopChallenge?: string | null
  desktopState?: string | null
}

export function parseStoredOAuthState(value: string): StoredOAuthState | null {
  try {
    const parsed: unknown = JSON.parse(value)
    if (!isRecord(parsed)) return null
    return typeof parsed.browserBinding === "string"
      ? {
          browserBinding: parsed.browserBinding,
          desktopChallenge: typeof parsed.desktopChallenge === "string" ? parsed.desktopChallenge : null,
          desktopState: typeof parsed.desktopState === "string" ? parsed.desktopState : null,
        }
      : null
  } catch {
    return null
  }
}

export class OAuthStateStore {
  constructor(private readonly kv: KVNamespace) {}

  get(state: string): Promise<string | null> {
    return this.kv.get(`${AUTH_STATE_PREFIX}${state}`)
  }

  delete(state: string): Promise<void> {
    return this.kv.delete(`${AUTH_STATE_PREFIX}${state}`)
  }

  put(state: string, value: string, expirationTtl: number): Promise<void> {
    return this.kv.put(`${AUTH_STATE_PREFIX}${state}`, value, { expirationTtl })
  }
}

export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
}

export interface GoogleIdentity {
  id: string
  email: string
  name: string
  picture: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readRequiredString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === "string" && value.length > 0 ? value : null
}

function parseGoogleIdentity(value: unknown): GoogleIdentity | null {
  if (!isRecord(value)) return null
  const id = readRequiredString(value, "id")
  const email = readRequiredString(value, "email")
  if (!id || !email) return null
  // Google omits profile name/photo for accounts that have not configured
  // public profile data. Keep the sign-in identity usable with safe defaults.
  return {
    id,
    email,
    name: readRequiredString(value, "name") ?? email,
    picture: readRequiredString(value, "picture") ?? "",
  }
}

export type GoogleOAuthStage = "token" | "userinfo"

export class GoogleOAuthProviderError extends Error {
  constructor(
    readonly stage: GoogleOAuthStage,
    readonly status: number,
    readonly providerMessage?: string,
  ) {
    super(`Google ${stage} request failed with status ${status}`)
    this.name = "GoogleOAuthProviderError"
  }
}

/** Narrow adapter around Google so callback orchestration does not own fetch details. */
export class GoogleOAuthClient {
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args)) {}

  async exchangeCode(code: string, config: GoogleOAuthConfig): Promise<string> {
    const response = await this.fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
    })

    if (!response.ok) {
      throw new GoogleOAuthProviderError("token", response.status, await response.text())
    }

    const tokens: unknown = await response.json()
    const accessToken = isRecord(tokens) ? readRequiredString(tokens, "access_token") : null
    if (!accessToken) {
      throw new GoogleOAuthProviderError("token", response.status, "Provider returned an invalid token response")
    }
    return accessToken
  }

  async getIdentity(accessToken: string): Promise<GoogleIdentity> {
    const response = await this.fetcher("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (!response.ok) {
      throw new GoogleOAuthProviderError("userinfo", response.status)
    }
    const identity = parseGoogleIdentity(await response.json())
    if (!identity) {
      throw new GoogleOAuthProviderError("userinfo", response.status, "Provider returned an invalid identity response")
    }
    return identity
  }
}

export interface UpsertedOAuthUser {
  userId: string
  isNew: boolean
}

export interface GoogleUserRow {
  id: string
  deleted_at: number | null
}

/** Owns the provider-to-local identity mapping and account reactivation behavior. */
export class OAuthIdentityService {
  constructor(private readonly db: D1Database) {}

  async upsertGoogleUser(
    googleUser: GoogleIdentity,
    now = Date.now(),
    createUserId: () => string = () => crypto.randomUUID(),
  ): Promise<UpsertedOAuthUser> {
    const existing = await this.db.prepare(
      "SELECT id, deleted_at FROM users WHERE google_sub = ?",
    ).bind(googleUser.id).first<GoogleUserRow>()

    if (existing) {
      const update = existing.deleted_at != null
        ? "UPDATE users SET email = ?, name = ?, avatar_url = ?, deleted_at = NULL, updated_at = ? WHERE id = ?"
        : "UPDATE users SET email = ?, name = ?, avatar_url = ?, updated_at = ? WHERE id = ?"
      await this.db.prepare(update)
        .bind(googleUser.email, googleUser.name, googleUser.picture, now, existing.id)
        .run()
      return { userId: existing.id, isNew: false }
    }

    const userId = createUserId()
    await this.db.prepare(
      "INSERT INTO users (id, email, name, avatar_url, google_sub, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'free', ?, ?)",
    ).bind(userId, googleUser.email, googleUser.name, googleUser.picture, googleUser.id, now, now).run()
    return { userId, isNew: true }
  }
}

function randomBase64Url(bytesLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLength))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export interface DesktopAuthorizationCodeInput {
  userId: string
  codeChallenge: string
  now?: number
  createCode?: () => string
}

/** Persist the short-lived one-time desktop handoff code used by the callback. */
export async function issueDesktopAuthorizationCode(
  db: D1Database,
  input: DesktopAuthorizationCodeInput,
): Promise<string> {
  const now = input.now ?? Date.now()
  const code = input.createCode?.() ?? randomBase64Url(32)
  await db.prepare(
    "INSERT INTO desktop_auth_codes (code_hash, user_id, code_challenge, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(await sha256Hex(code), input.userId, input.codeChallenge, now + DESKTOP_AUTH_TTL_MS, now).run()
  return code
}

/** Keep session issuance behind a named boundary for future cookie policy changes. */
export class OAuthSessionIssuer {
  constructor(private readonly db: D1Database) {}

  issue(userId: string): ReturnType<typeof createSession> {
    return createSession(this.db, userId)
  }
}
