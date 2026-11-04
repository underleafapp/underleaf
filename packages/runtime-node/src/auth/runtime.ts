import { randomUUID } from "node:crypto"
import { z } from "zod"
import { deviceAuthorizationSchema } from "@underleaf/contracts/auth/agent"
import type { AuthRuntimePort, RuntimeLoginChallenge } from "@underleaf/application-core/runtime"
import { RuntimeError } from "../errors"
import { AuthService } from "./service"
import { profileSchema } from "./profiles"

const challengeSchema = z.object({ profile: profileSchema, authorization: deviceAuthorizationSchema, expiresAt: z.number().int().positive() }).strict()
type Challenge = z.infer<typeof challengeSchema>
export interface LoginChallengeStore { put(id: string, value: Challenge): Promise<void>; get(id: string): Promise<Challenge | null>; delete(id: string): Promise<void> }
export class SystemLoginChallengeStore implements LoginChallengeStore {
  private async keyring() {
    try { return await import("@napi-rs/keyring/keytar.js") }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The system credential store is unavailable for sign-in.", { cause }) }
  }
  async put(id: string, value: Challenge) {
    try { await (await this.keyring()).setPassword("underleaf-cli-login", id, JSON.stringify(challengeSchema.parse(value))) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to save the sign-in request securely.", { cause }) }
  }
  async get(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new RuntimeError("INVALID_INPUT", "Invalid sign-in handle.")
    try {
      const raw = await (await this.keyring()).getPassword("underleaf-cli-login", id)
      return raw === null ? null : challengeSchema.parse(JSON.parse(raw))
    } catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to read the sign-in request.", { cause }) }
  }
  async delete(id: string) {
    try { await (await this.keyring()).deletePassword("underleaf-cli-login", id) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to remove the sign-in request.", { cause }) }
  }
}

/** Opaque challenges survive CLI restarts without exposing device codes to agents. */
export function createAuthRuntime(auth: AuthService, challenges: LoginChallengeStore = new SystemLoginChallengeStore()): AuthRuntimePort {
  return {
    async beginLogin(request, signal): Promise<RuntimeLoginChallenge> {
      const authorization = await auth.beginLogin(request.profile, request.scopes, request.clientName, signal)
      const loginId = randomUUID()
      await challenges.put(loginId, { profile: request.profile, authorization, expiresAt: Date.now() + authorization.expiresIn * 1000 })
      const { deviceCode: _deviceCode, ...publicChallenge } = authorization
      return { ...publicChallenge, loginId, profile: request.profile.name }
    },
    async completeLogin(request, signal) {
      const pending = await challenges.get(request.loginId)
      if (!pending || pending.expiresAt <= Date.now()) throw new RuntimeError("AUTH_REQUIRED", "The sign-in request expired. Start sign-in again.")
      const result = await auth.completeLogin(pending.profile, { ...pending.authorization, expiresIn: Math.max(1, Math.ceil((pending.expiresAt - Date.now()) / 1000)) }, signal)
      await challenges.delete(request.loginId).catch(() => process.emitWarning("Connected successfully, but the expired sign-in request could not be removed."))
      return { connected: true, ...result }
    },
    cancelLogin(request) { void challenges.delete(request.loginId).catch(() => process.emitWarning("The cancelled sign-in request could not be removed from credential storage.")) },
    status: request => auth.status(request.profile),
    logout: (request, signal) => auth.logout(request.profile, signal),
    async listProfiles() {
      const defaultName = await auth.profiles.defaultProfile()
      return Promise.all((await auth.profiles.list()).map(async profile => ({ ...profile, connected: (await auth.status(profile.name)).connected, isDefault: profile.name === defaultName })))
    },
    setDefaultProfile: request => auth.profiles.setDefault(request.profile),
  }
}
