import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import path from "node:path"
import { tmpdir } from "node:os"
import { AuthService } from "./service"
import { ProfileStore } from "./profiles"
import type { CredentialStore, StoredCredential } from "./credentials"

let directory: string
beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), "underleaf-auth-test-")) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })
const baseCredential = { accessToken: "secret-access", tokenType: "Bearer" as const, expiresIn: 900, refreshToken: "secret-refresh", scope: "documents:read documents:write", grant: { id: "grant", name: "Agent" }, user: { id: "user", email: "user@example.test", name: null } }
class MemoryCredentials implements CredentialStore {
  value: StoredCredential | null = null
  async get() { return this.value ? structuredClone(this.value) : null }
  async set(_profile: string, value: StoredCredential) { this.value = structuredClone(value) }
  async delete() { this.value = null }
}
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })
describe("device connection runtime", () => {
  it("polls until approval, stores secrets only in credential storage, and returns public account details", async () => {
    const credentials = new MemoryCredentials()
    const profiles = new ProfileStore(directory)
    const profile = { name: "personal", apiUrl: "https://underleaf.test" }
    const fetchPort = vi.fn<typeof fetch>().mockResolvedValueOnce(response({ deviceCode: "private-device", userCode: "ABCD-EFGH", verificationUri: "https://underleaf.test/auth/device", verificationUriComplete: "https://underleaf.test/auth/device?code=ABCD-EFGH", expiresIn: 600, interval: 5 })).mockResolvedValueOnce(response({ error: "authorization_pending" }, 400)).mockResolvedValueOnce(response(baseCredential))
    const wait = vi.fn(async () => undefined)
    const service = new AuthService({ credentials, profiles, fetch: fetchPort, now: () => 1_000_000, wait })
    const authorization = await service.beginLogin(profile, ["documents:read"], "Agent")
    const connected = await service.completeLogin(profile, authorization)
    expect(wait).toHaveBeenCalledWith(5000, undefined)
    expect(connected).toEqual({ profile: "personal", user: baseCredential.user, grant: baseCredential.grant })
    expect(credentials.value?.accessToken).toBe("secret-access")
    expect(await readFile(path.join(directory, "profiles.json"), "utf8")).not.toContain("secret")
    expect(JSON.stringify(await service.status("personal"))).not.toContain("secret")
  })
  it("reuses a durable refresh request after the response is lost", async () => {
    const credentials = new MemoryCredentials()
    credentials.value = { ...baseCredential, expiresAt: 100 }
    const profiles = new ProfileStore(directory)
    await profiles.save({ name: "personal", apiUrl: "https://underleaf.test" })
    const requests: unknown[] = []
    let attempt = 0
    const fetchPort = vi.fn<typeof fetch>(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)))
      if (++attempt === 1) throw new TypeError("lost response")
      return response({ ...baseCredential, accessToken: "rotated-access", refreshToken: "rotated-refresh" })
    })
    const service = new AuthService({ credentials, profiles, fetch: fetchPort, now: () => 1000 })
    await expect(service.access("personal")).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })
    const requestId = credentials.value?.refreshRequestId
    expect(requestId).toBeTruthy()
    expect(await service.access("personal")).toMatchObject({ accessToken: "rotated-access" })
    expect(requests).toEqual([{ grantType: "refresh_token", refreshToken: "secret-refresh", requestId }, { grantType: "refresh_token", refreshToken: "secret-refresh", requestId }])
    expect(credentials.value?.refreshRequestId).toBeUndefined()
  })
  it("serializes refresh across two runtime instances", async () => {
    const credentials = new MemoryCredentials()
    credentials.value = { ...baseCredential, expiresAt: 100 }
    const profiles = new ProfileStore(directory)
    await profiles.save({ name: "personal", apiUrl: "https://underleaf.test" })
    const fetchPort = vi.fn<typeof fetch>().mockResolvedValue(response(baseCredential))
    const first = new AuthService({ credentials, profiles, fetch: fetchPort, now: () => 1000 })
    const second = new AuthService({ credentials, profiles, fetch: fetchPort, now: () => 1000 })
    await Promise.all([first.access("personal"), second.access("personal")])
    expect(fetchPort).toHaveBeenCalledTimes(1)
  })
  it("does not send a refresh if credential persistence fails before the request", async () => {
    const credentials = new MemoryCredentials()
    credentials.value = { ...baseCredential, expiresAt: 100 }
    const profiles = new ProfileStore(directory)
    await profiles.save({ name: "personal", apiUrl: "https://underleaf.test" })
    credentials.set = vi.fn().mockRejectedValue(new Error("keychain unavailable"))
    const fetchPort = vi.fn<typeof fetch>()
    const service = new AuthService({ credentials, profiles, fetch: fetchPort, now: () => 1000 })
    await expect(service.access("personal")).rejects.toThrow("keychain unavailable")
    expect(fetchPort).not.toHaveBeenCalled()
  })
  it("returns an explicit denial without saving a profile", async () => {
    const credentials = new MemoryCredentials()
    const profiles = new ProfileStore(directory)
    const service = new AuthService({ credentials, profiles, fetch: vi.fn<typeof fetch>().mockResolvedValue(response({ error: "access_denied" }, 400)) })
    await expect(service.completeLogin({ name: "personal", apiUrl: "https://underleaf.test" }, { deviceCode: "device", userCode: "code", verificationUri: "https://underleaf.test/auth/device", verificationUriComplete: "https://underleaf.test/auth/device", expiresIn: 600, interval: 5 })).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(credentials.value).toBeNull(); expect(await profiles.list()).toEqual([])
  })
  it("removes the local connection even when remote grant revocation fails", async () => {
    const credentials = new MemoryCredentials()
    credentials.value = { ...baseCredential, expiresAt: Date.now() + 10 * 60_000 }
    const profiles = new ProfileStore(directory)
    await profiles.save({ name: "personal", apiUrl: "https://underleaf.test" })
    const fetchPort = vi.fn<typeof fetch>().mockResolvedValue(response({ error: { code: "STORAGE_UNAVAILABLE", message: "Underleaf is offline.", retryable: true } }, 503))
    const service = new AuthService({ credentials, profiles, fetch: fetchPort })

    await expect(service.logout("personal")).rejects.toMatchObject({
      code: "STORAGE_UNAVAILABLE",
      message: expect.stringContaining("local connection was removed"),
      retryable: true,
    })
    expect(credentials.value).toBeNull()
    expect(fetchPort).toHaveBeenCalledTimes(1)
  })
})
