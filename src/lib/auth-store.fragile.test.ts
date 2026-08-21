import { beforeEach, describe, expect, it, vi } from "vitest"

const { mockGetUserId } = vi.hoisted(() => ({
  mockGetUserId: vi.fn(() => "anon-1"),
}))

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }))
vi.mock("@/lib/utils", () => ({ getUserId: mockGetUserId }))
vi.mock("@/lib/onboarding", () => ({ applyUserOnboardingState: vi.fn() }))
vi.mock("@/lib/sentry", () => ({ captureSentryException: vi.fn() }))
vi.mock("@/lib/client-logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { clearMigrateFailureReports, useAuthStore } from "./auth-store"

const USER = {
  id: "user-1",
  email: "user@example.com",
  name: "User",
  avatar_url: null,
  plan: "free",
}

function response(body: unknown, ok = true) {
  return Promise.resolve({
    ok,
    status: ok ? 200 : 500,
    json: () => Promise.resolve(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  mockGetUserId.mockReturnValue("anon-1")
  useAuthStore.setState({ user: null, loading: false, effectiveUserId: "anon-1" })
  window.history.replaceState({}, "", "/")
  clearMigrateFailureReports()
})

describe("effectiveUserId synchronization", () => {
  it("uses the fetched account id after initAuth", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string | URL | Request) => {
      if (url === "/api/sessions/migrate") return response({})
      return response({ user: USER })
    }))

    await useAuthStore.getState().initAuth()

    expect(useAuthStore.getState().effectiveUserId).toBe("user-1")
  })

  it("tracks refresh transitions in both directions", async () => {
    vi.stubGlobal("fetch", vi.fn(() => response({ user: USER })))
    await useAuthStore.getState().refreshUser()
    expect(useAuthStore.getState().effectiveUserId).toBe("user-1")

    vi.stubGlobal("fetch", vi.fn(() => response({ error: "expired" }, false)))
    await useAuthStore.getState().refreshUser()

    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().effectiveUserId).toBe("anon-1")
  })
})
