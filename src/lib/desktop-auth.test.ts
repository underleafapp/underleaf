import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { beginDesktopAuth, completeDesktopAuth } from "./desktop-auth"

const api = {
  invoke: vi.fn(),
  on: vi.fn(),
  openExternal: vi.fn(),
}

function pendingState(): string {
  const raw = sessionStorage.getItem("underleaf:desktop-oauth-pending")
  if (!raw) throw new Error("expected pending desktop auth")
  return (JSON.parse(raw) as { state: string }).state
}

describe("desktop auth handoff", () => {
  beforeEach(() => {
    sessionStorage.clear()
    vi.clearAllMocks()
    ;(window as any).underleafDesktop = api
    api.openExternal.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete (window as any).underleafDesktop
  })

  it("launches a PKCE-bound system-browser URL without placing the verifier in it", async () => {
    await beginDesktopAuth()

    const url = new URL(api.openExternal.mock.calls[0][0])
    const challenge = url.searchParams.get("desktop_challenge")
    const state = url.searchParams.get("desktop_state")
    expect(url.pathname).toBe("/api/auth/google")
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(api.openExternal.mock.calls[0][0]).not.toContain("verifier")
    expect(pendingState()).toBe(state)
  })

  it("coalesces parallel sign-in clicks into one browser launch", async () => {
    await Promise.all([beginDesktopAuth(), beginDesktopAuth()])
    expect(api.openExternal).toHaveBeenCalledOnce()
  })

  it("exchanges only a callback matching the retained state", async () => {
    await beginDesktopAuth()
    const state = pendingState()
    const refreshUser = vi.fn().mockResolvedValue({ id: "user-1" })
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal("fetch", fetchMock)

    await expect(completeDesktopAuth({ code: "a".repeat(43), state }, refreshUser)).resolves.toBe("complete")
    expect(fetchMock).toHaveBeenCalledWith("https://underleaf.xyz/api/auth/desktop-exchange", expect.objectContaining({
      method: "POST",
      credentials: "include",
    }))
    expect(refreshUser).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem("underleaf:desktop-oauth-pending")).toBeNull()
  })

  it("ignores a callback with a mismatched state without contacting the API", async () => {
    await beginDesktopAuth()
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)

    await expect(completeDesktopAuth({ code: "a".repeat(43), state: "b".repeat(43) }, vi.fn())).resolves.toBe("ignored")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("explains why a valid callback cannot complete after a cold start", async () => {
    await expect(completeDesktopAuth({ code: "a".repeat(43), state: "b".repeat(43) }, vi.fn()))
      .rejects.toThrow("This sign-in link expired")
  })

  it("treats an exchange without an authenticated refresh result as a failed sign-in", async () => {
    await beginDesktopAuth()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal("fetch", fetchMock)

    await expect(completeDesktopAuth({ code: "a".repeat(43), state: pendingState() }, vi.fn().mockResolvedValue(null)))
      .rejects.toThrow("Sign-in was not accepted")
  })
})
