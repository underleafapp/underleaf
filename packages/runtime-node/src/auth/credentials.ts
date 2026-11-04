import { z } from "zod"
import { agentCredentialSchema } from "@underleaf/contracts/auth/agent"
import { RuntimeError } from "../errors"

export const storedCredentialSchema = agentCredentialSchema.extend({
  expiresAt: z.number().int().positive(), refreshRequestId: z.string().optional(),
})
export type StoredCredential = z.infer<typeof storedCredentialSchema>
export interface CredentialStore {
  get(profile: string): Promise<StoredCredential | null>
  set(profile: string, value: StoredCredential): Promise<void>
  delete(profile: string): Promise<void>
}

/** Native OS credentials remain optional for offline commands; no plaintext fallback. */
export class SystemCredentialStore implements CredentialStore {
  private async keyring() {
    try { return await import("@napi-rs/keyring/keytar.js") }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The system credential store is unavailable. Offline document commands remain available.", { cause }) }
  }
  async get(profile: string): Promise<StoredCredential | null> {
    try {
      const value = await (await this.keyring()).getPassword("underleaf-cli", profile)
      if (value === null) return null
      const parsed = storedCredentialSchema.safeParse(JSON.parse(value))
      if (!parsed.success) throw new RuntimeError("AUTH_REQUIRED", "The saved connection is invalid. Sign in again.")
      return parsed.data
    } catch (cause) {
      if (cause instanceof RuntimeError) throw cause
      throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to read the system credential store.", { cause })
    }
  }
  async set(profile: string, value: StoredCredential): Promise<void> {
    const parsed = storedCredentialSchema.parse(value)
    try { await (await this.keyring()).setPassword("underleaf-cli", profile, JSON.stringify(parsed)) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to save the connection in the system credential store. Sign in again after restoring access.", { cause }) }
  }
  async delete(profile: string): Promise<void> {
    try { await (await this.keyring()).deletePassword("underleaf-cli", profile) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to remove the connection from the system credential store.", { cause }) }
  }
}
