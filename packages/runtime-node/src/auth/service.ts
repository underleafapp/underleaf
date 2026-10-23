import path from "node:path"
import { mkdir } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { agentCredentialSchema, deviceAuthorizationSchema, type AgentScope, type DeviceAuthorization } from "@underleaf/contracts/auth/agent"
import { CloudHttp, type FetchPort } from "../cloud/http"
import { withFileLock } from "../files/lock"
import { RuntimeError, checkAbort } from "../errors"
import { ProfileStore, validateApiUrl, type ConnectionProfile } from "./profiles"
import { SystemCredentialStore, type CredentialStore, type StoredCredential } from "./credentials"

export interface AuthServiceOptions {
  credentials?: CredentialStore
  profiles?: ProfileStore
  fetch?: FetchPort
  now?: () => number
  wait?: (milliseconds: number, signal?: AbortSignal) => Promise<void>
}
async function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  checkAbort(signal)
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new RuntimeError("CANCELLED", "Sign-in was cancelled.")) }
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve() }, milliseconds)
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })
}

/** Device sign-in and replay-safe refresh use the same account as the website. */
export class AuthService {
  readonly credentials: CredentialStore
  readonly profiles: ProfileStore
  private readonly now: () => number
  constructor(private readonly options: AuthServiceOptions = {}) {
    this.credentials = options.credentials ?? new SystemCredentialStore()
    this.profiles = options.profiles ?? new ProfileStore()
    this.now = options.now ?? Date.now
  }
  private http(profile: ConnectionProfile) { return new CloudHttp(validateApiUrl(profile.apiUrl), this.options.fetch) }
  async beginLogin(profile: ConnectionProfile, scopes: readonly AgentScope[], clientName: string, signal?: AbortSignal): Promise<DeviceAuthorization> {
    return this.http(profile).request("/api/auth/device-authorizations", deviceAuthorizationSchema, { method: "POST", body: { clientName, scopes }, signal })
  }
  async completeLogin(profile: ConnectionProfile, authorization: DeviceAuthorization, signal?: AbortSignal): Promise<{ profile: string; user: StoredCredential["user"]; grant: StoredCredential["grant"] }> {
    const expiresAt = this.now() + authorization.expiresIn * 1000
    let interval = authorization.interval * 1000
    while (this.now() < expiresAt) {
      checkAbort(signal)
      try {
        const credential = await this.http(profile).request("/api/auth/device-token", agentCredentialSchema, { method: "POST", body: { grantType: "device_code", deviceCode: authorization.deviceCode }, signal })
        await this.credentials.set(profile.name, { ...credential, expiresAt: this.now() + credential.expiresIn * 1000 })
        await this.profiles.save(profile)
        return { profile: profile.name, user: credential.user, grant: credential.grant }
      } catch (error) {
        const kind = error instanceof RuntimeError ? error.details?.authError : undefined
        if (kind === "slow_down") interval += 5000
        else if (kind === "access_denied") throw new RuntimeError("FORBIDDEN", "The connection request was declined.")
        else if (kind === "expired_token") break
        else if (kind !== "authorization_pending") throw error
      }
      await (this.options.wait ?? wait)(interval, signal)
    }
    throw new RuntimeError("AUTH_REQUIRED", "The sign-in code expired. Start sign-in again.")
  }
  async access(profileName: string, signal?: AbortSignal): Promise<{ profile: ConnectionProfile; accessToken: string }> {
    const profile = await this.profiles.get(profileName)
    await mkdir(this.profiles.directory, { recursive: true, mode: 0o700 })
    return withFileLock(path.join(this.profiles.directory, `refresh-${profile.name}`), async () => {
      checkAbort(signal)
      const current = await this.credentials.get(profile.name)
      if (!current) throw new RuntimeError("AUTH_REQUIRED", "Sign in to connect this computer to Underleaf.")
      if (current.expiresAt > this.now() + 60_000 && !current.refreshRequestId) return { profile, accessToken: current.accessToken }
      const pending = { ...current, refreshRequestId: current.refreshRequestId ?? randomUUID() }
      // Persist the request ID before sending: a lost reply or keychain failure can retry the same rotation.
      await this.credentials.set(profile.name, pending)
      const next = await this.http(profile).request("/api/auth/device-token", agentCredentialSchema, { method: "POST", body: { grantType: "refresh_token", refreshToken: pending.refreshToken, requestId: pending.refreshRequestId }, signal })
      const stored: StoredCredential = { ...next, expiresAt: this.now() + next.expiresIn * 1000 }
      await this.credentials.set(profile.name, stored)
      return { profile, accessToken: next.accessToken }
    }, { signal })
  }
  async request<T>(profileName: string, route: string, schema: z.ZodType<T>, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
    const connection = await this.access(profileName, options.signal)
    return this.http(connection.profile).request(route, schema, { ...options, accessToken: connection.accessToken })
  }
  async logout(profileName: string, signal?: AbortSignal): Promise<void> {
    const credential = await this.credentials.get(profileName)
    let revokeFailure: unknown
    if (credential) {
      try {
        await this.request(profileName, `/api/auth/agent-grants/${encodeURIComponent(credential.grant.id)}`, z.object({ revoked: z.literal(true) }), { method: "DELETE", signal })
      } catch (cause) {
        revokeFailure = cause
      }
    }
    await this.credentials.delete(profileName)
    if (revokeFailure instanceof RuntimeError) {
      throw new RuntimeError(revokeFailure.code, `The local connection was removed, but Underleaf could not revoke the grant: ${revokeFailure.message}`, {
        cause: revokeFailure,
        ...(revokeFailure.status === undefined ? {} : { status: revokeFailure.status }),
        retryable: revokeFailure.retryable,
        ...(revokeFailure.details === undefined ? {} : { details: revokeFailure.details }),
      })
    }
    if (revokeFailure !== undefined) {
      throw new RuntimeError("STORAGE_UNAVAILABLE", "The local connection was removed, but Underleaf could not revoke the grant.", { cause: revokeFailure, retryable: true })
    }
  }
  async status(profileName: string): Promise<{ connected: boolean; profile: string; user?: StoredCredential["user"]; grant?: StoredCredential["grant"] }> {
    const credential = await this.credentials.get(profileName)
    return { connected: credential !== null, profile: profileName, ...(credential ? { user: credential.user, grant: credential.grant } : {}) }
  }
}
