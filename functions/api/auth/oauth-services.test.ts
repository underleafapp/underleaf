import { describe, expect, it, vi } from "vitest"
import {
  GoogleOAuthClient,
  GoogleOAuthProviderError,
  OAuthIdentityService,
  OAuthStateStore,
  validateOAuthReturnTo,
  issueDesktopAuthorizationCode,
  parseStoredOAuthState,
} from "./oauth-services"

describe("OAuth state service", () => {
  it("parses only browser-bound state and keeps desktop fields optional", () => {
    expect(parseStoredOAuthState(JSON.stringify({ browserBinding: "browser-1" }))).toEqual({
      browserBinding: "browser-1",
      desktopChallenge: null,
      desktopState: null,
    })
    expect(parseStoredOAuthState("not-json")).toBeNull()
    expect(parseStoredOAuthState(JSON.stringify({ browserBinding: 1 }))).toBeNull()
  })

  it("keeps the callback key prefix in the state store", async () => {
    const kv = { get: vi.fn().mockResolvedValue("state"), delete: vi.fn().mockResolvedValue(undefined), put: vi.fn().mockResolvedValue(undefined) } as unknown as KVNamespace
    const store = new OAuthStateStore(kv)
    await store.put("s1", "value", 600)
    await store.get("s1")
    await store.delete("s1")
    expect(kv.put).toHaveBeenCalledWith("auth_state:s1", "value", { expirationTtl: 600 })
    expect(kv.get).toHaveBeenCalledWith("auth_state:s1")
    expect(kv.delete).toHaveBeenCalledWith("auth_state:s1")
  })

  it("accepts only same-site device approval return paths", () => {
    expect(validateOAuthReturnTo("/auth/device?code=ABCD-EFGH")).toBe("/auth/device?code=ABCD-EFGH")
    expect(validateOAuthReturnTo("https://evil.example/auth/device?code=ABCD-EFGH")).toBeNull()
    expect(validateOAuthReturnTo("//evil.example/auth/device?code=ABCD-EFGH")).toBeNull()
    expect(validateOAuthReturnTo("/auth/device?code=ABCD-EFGH&redirect=https://evil.example")).toBeNull()
    expect(validateOAuthReturnTo("/auth/device?code=ABCD-!!!!")).toBeNull()
    expect(parseStoredOAuthState(JSON.stringify({ browserBinding: "b", returnTo: "//evil.example" }))).toBeNull()
  })
})

describe("Google OAuth client", () => {
  const config = { clientId: "client", clientSecret: "secret", redirectUri: "https://app.test/callback" }

  it("exchanges a code and fetches a typed identity", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "g1", email: "a@b.test", name: "A", picture: "avatar" }), { status: 200 }))
    const client = new GoogleOAuthClient(fetcher as unknown as typeof fetch)
    await expect(client.exchangeCode("code", config)).resolves.toBe("access")
    await expect(client.getIdentity("access")).resolves.toEqual({ id: "g1", email: "a@b.test", name: "A", picture: "avatar" })
    expect(fetcher).toHaveBeenNthCalledWith(1, "https://oauth2.googleapis.com/token", expect.objectContaining({ method: "POST" }))
    expect(fetcher).toHaveBeenNthCalledWith(2, "https://www.googleapis.com/oauth2/v2/userinfo", expect.objectContaining({ headers: { Authorization: "Bearer access" } }))
  })

  it("labels provider failures by callback stage", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("bad token", { status: 400 }))
    const client = new GoogleOAuthClient(fetcher as unknown as typeof fetch)
    await expect(client.exchangeCode("code", config)).rejects.toMatchObject<Partial<GoogleOAuthProviderError>>({ stage: "token", status: 400, providerMessage: "bad token" })
  })

  it("rejects missing identity keys but accepts optional profile fields", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    const client = new GoogleOAuthClient(fetcher as unknown as typeof fetch)

    await expect(client.exchangeCode("code", config)).rejects.toMatchObject({ stage: "token" })
    const identityFetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "g1", email: "a@b.test" }), { status: 200 }))
    await expect(new GoogleOAuthClient(identityFetcher as unknown as typeof fetch).getIdentity("access")).resolves.toEqual({
      id: "g1",
      email: "a@b.test",
      name: "a@b.test",
      picture: "",
    })
    const malformedIdentityFetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: "A" }), { status: 200 }))
    await expect(new GoogleOAuthClient(malformedIdentityFetcher as unknown as typeof fetch).getIdentity("access")).rejects.toMatchObject({ stage: "userinfo" })
  })
})

describe("OAuth identity service", () => {
  const identity = { id: "g1", email: "a@b.test", name: "A", picture: "avatar" }

  it("inserts new users and returns a local identity", async () => {
    const first = vi.fn().mockResolvedValue(null)
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const db = { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue({ first, run }) }) } as unknown as D1Database
    const result = await new OAuthIdentityService(db).upsertGoogleUser(identity, 100, () => "user-1")
    expect(result).toEqual({ userId: "user-1", isNew: true })
    expect(db.prepare).toHaveBeenLastCalledWith(expect.stringContaining("INSERT INTO users"))
  })

  it("updates and reactivates an existing user without creating a new id", async () => {
    const first = vi.fn().mockResolvedValue({ id: "user-1", deleted_at: 50 })
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const db = { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue({ first, run }) }) } as unknown as D1Database
    await expect(new OAuthIdentityService(db).upsertGoogleUser(identity, 100, () => "ignored")).resolves.toEqual({ userId: "user-1", isNew: false })
    expect(db.prepare).toHaveBeenLastCalledWith(expect.stringContaining("deleted_at = NULL"))
  })

  it("persists desktop authorization code material through its narrow boundary", async () => {
    const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    const db = { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue({ run }) }) } as unknown as D1Database
    await expect(issueDesktopAuthorizationCode(db, { userId: "u1", codeChallenge: "challenge", now: 100, createCode: () => "desktop-code" })).resolves.toBe("desktop-code")
    expect(db.prepare).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO desktop_auth_codes"))
  })
})
