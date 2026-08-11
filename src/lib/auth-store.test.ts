import { describe, it, expect, vi, beforeEach } from "vitest"
import { useAuthStore } from "./auth-store"

const { mockToast, mockApplyOnboardingState, mockGetUserId, mockCaptureSentry, mockLogger } = vi.hoisted(() => ({
  mockToast: { error: vi.fn(), success: vi.fn() },
  mockApplyOnboardingState: vi.fn(),
  mockGetUserId: vi.fn(() => "test-anonymous-id"),
  mockCaptureSentry: vi.fn(),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mockToast }))
vi.mock("@/lib/utils", () => ({ getUserId: mockGetUserId }))
vi.mock("@/lib/onboarding", () => ({ applyUserOnboardingState: mockApplyOnboardingState }))
vi.mock("@/lib/sentry", () => ({ captureSentryException: mockCaptureSentry }))
vi.mock("@/lib/client-logger", () => ({ logger: mockLogger }))

const USER = { id: "user-1", email: "test@test.com", name: "Test", avatar_url: null, plan: "free" }

function stubFetch(handler: (url: string | URL | Request, init?: RequestInit) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>) {
  vi.stubGlobal("fetch", vi.fn(handler))
}

function stubFetchOk(body: unknown, status = 200) {
  stubFetch(() => Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }))
}

function resetStore() {
  useAuthStore.setState({
    user: null,
    loading: false,
    effectiveUserId: mockGetUserId(),
  })
}

const MIGRATE_REPORT_KINDS = ["status", "incomplete", "exception"] as const

beforeEach(() => {
  resetStore()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  mockGetUserId.mockImplementation(() => "test-anonymous-id")
  window.history.replaceState({}, "", "/")
  // The Sentry throttle markers are per-browser and persist across tests;
  // clear all three kinds so a marker left by one test can't silently
  // suppress (or flake) a later test's expected Sentry report.
  for (const kind of MIGRATE_REPORT_KINDS) {
    localStorage.removeItem(`underleaf:migrate-report:${kind}`)
  }
})

describe("auth-store", () => {
  it("initializes with default state", () => {
    resetStore()
    const s = useAuthStore.getState()
    expect(s.user).toBeNull()
    expect(s.loading).toBe(false)
    expect(s.effectiveUserId).toBe("test-anonymous-id")
  })

  it("setUser updates user and effectiveUserId", () => {
    useAuthStore.getState().setUser(USER)
    const s = useAuthStore.getState()
    expect(s.user).toEqual(USER)
    expect(s.effectiveUserId).toBe("user-1")
  })

  it("setUser with null resets effectiveUserId", () => {
    useAuthStore.getState().setUser(USER)
    useAuthStore.getState().setUser(null)
    const s = useAuthStore.getState()
    expect(s.user).toBeNull()
    expect(s.effectiveUserId).toBeTruthy()
  })

  it("setLoading updates loading state", () => {
    useAuthStore.getState().setLoading(false)
    expect(useAuthStore.getState().loading).toBe(false)
    useAuthStore.getState().setLoading(true)
    expect(useAuthStore.getState().loading).toBe(true)
  })
})

describe("initAuth", () => {
  it("strips is_new and auth_error params from the URL", async () => {
    window.history.replaceState({}, "", "/?is_new=true")
    stubFetchOk({ user: null })
    const replaceSpy = vi.spyOn(window.history, "replaceState")

    await useAuthStore.getState().initAuth()

    expect(replaceSpy).toHaveBeenCalled()
    const cleanedUrl = new URL(replaceSpy.mock.calls[0][2] as string)
    expect(cleanedUrl.searchParams.has("is_new")).toBe(false)
  })

  it("shows a toast for known auth_error codes", async () => {
    window.history.replaceState({}, "", "/?auth_error=access_denied")
    stubFetchOk({ user: null })

    await useAuthStore.getState().initAuth()

    expect(mockToast.error).toHaveBeenCalledWith("Sign-in was cancelled. Please try again.")
  })

  it("falls back to the generic message for unknown auth_error codes", async () => {
    window.history.replaceState({}, "", "/?auth_error=weird_code")
    stubFetchOk({ user: null })

    await useAuthStore.getState().initAuth()

    expect(mockToast.error).toHaveBeenCalledWith("Sign-in failed. Please try again.")
  })

  it("does not rewrite the URL when no auth params are present", async () => {
    stubFetchOk({ user: null })
    const replaceSpy = vi.spyOn(window.history, "replaceState")

    await useAuthStore.getState().initAuth()

    expect(replaceSpy).not.toHaveBeenCalled()
  })

  it("sets the fetched user and stops loading", async () => {
    stubFetchOk({ user: USER })
    await useAuthStore.getState().initAuth()

    const s = useAuthStore.getState()
    expect(s.user).toEqual(USER)
    expect(s.loading).toBe(false)
    expect(mockApplyOnboardingState).toHaveBeenCalledWith(USER)
  })

  it("migrates anonymous sessions when the anonymous id differs from the user id", async () => {
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })
    const fetchMock = vi.mocked(globalThis.fetch)

    await useAuthStore.getState().initAuth()

    expect(fetchMock).toHaveBeenCalledWith("/api/sessions/migrate", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ anonymousId: "test-anonymous-id" }),
    }))
  })

  it("does not migrate when the anonymous id equals the user id", async () => {
    mockGetUserId.mockImplementation(() => "user-1")
    stubFetch(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) }))

    await useAuthStore.getState().initAuth()

    const calls = vi.mocked(globalThis.fetch).mock.calls
    expect(calls.some(([url]) => url === "/api/sessions/migrate")).toBe(false)
  })

  it("treats a failed me request as signed out without crashing", async () => {
    stubFetch(() => Promise.reject(new TypeError("network down")))
    await useAuthStore.getState().initAuth()

    const s = useAuthStore.getState()
    expect(s.user).toBeNull()
    expect(s.loading).toBe(false)
  })

  it("logs and reports migrate failures without throwing", async () => {
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.reject(new TypeError("migrate boom"))
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })

    await useAuthStore.getState().initAuth()

    expect(mockLogger.warn).toHaveBeenCalled()
    expect(mockCaptureSentry).toHaveBeenCalled()
  })

  it("throttles repeated Sentry reports for a persistently failing migration", async () => {
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.reject(new TypeError("migrate boom"))
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })

    await useAuthStore.getState().initAuth()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(1)

    // The migration is still retried (and still logged) on the next boot, but
    // the second failure inside the throttle window must not raise another
    // Sentry event.
    await useAuthStore.getState().initAuth()
    expect(mockLogger.warn).toHaveBeenCalled()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(1)
  })

  it("reports a new migration failure after a success clears the throttle", async () => {
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.reject(new TypeError("migrate boom"))
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })

    await useAuthStore.getState().initAuth()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(1)

    // A full success resets the throttle markers.
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ draftsSkipped: false, draftsFailed: [] }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })
    await useAuthStore.getState().initAuth()

    // A fresh failure right after a success must be reported promptly.
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.reject(new TypeError("migrate boom again"))
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })
    await useAuthStore.getState().initAuth()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(2)
  })

  it("throttles status and incomplete reports under separate markers", async () => {
    // migrateSessions is fire-and-forget from initAuth's perspective, so
    // flush pending microtasks before asserting on the reports it fires.
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

    // Boot 1: a non-OK migrate response reports the status kind.
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({}) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })
    await useAuthStore.getState().initAuth()
    await flush()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(1)

    // Boot 2: an incomplete (skipped drafts) success reports the incomplete
    // kind — its marker is separate from the status marker, so it still fires.
    stubFetch((url) => {
      if (url === "/api/sessions/migrate") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ draftsSkipped: true, draftsFailed: [] }) })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ user: USER }) })
    })
    await useAuthStore.getState().initAuth()
    await flush()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(2)

    // Boot 3: another incomplete failure inside the window is suppressed.
    await useAuthStore.getState().initAuth()
    await flush()
    expect(mockCaptureSentry).toHaveBeenCalledTimes(2)
  })
})

describe("signOut", () => {
  it("clears the user and resets effectiveUserId", async () => {
    useAuthStore.getState().setUser(USER)
    stubFetchOk({ ok: true })

    await useAuthStore.getState().signOut()

    const s = useAuthStore.getState()
    expect(s.user).toBeNull()
    expect(s.effectiveUserId).toBe("test-anonymous-id")
    expect(mockApplyOnboardingState).toHaveBeenCalledWith(null)
  })

  it("clears local state even when the server request fails", async () => {
    useAuthStore.getState().setUser(USER)
    stubFetch(() => Promise.reject(new TypeError("network down")))

    await useAuthStore.getState().signOut()

    expect(useAuthStore.getState().user).toBeNull()
    expect(mockLogger.warn).toHaveBeenCalled()
    expect(mockCaptureSentry).toHaveBeenCalled()
  })

  it("clears local state even when the server responds with an error status", async () => {
    useAuthStore.getState().setUser(USER)
    stubFetchOk({ error: "boom" }, 500)

    await useAuthStore.getState().signOut()

    expect(useAuthStore.getState().user).toBeNull()
  })
})

describe("refreshUser", () => {
  it("toggles loading, sets the user and returns it", async () => {
    stubFetchOk({ user: USER })

    const result = await useAuthStore.getState().refreshUser()

    expect(result).toEqual(USER)
    expect(useAuthStore.getState().user).toEqual(USER)
    expect(useAuthStore.getState().loading).toBe(false)
    expect(mockApplyOnboardingState).toHaveBeenCalledWith(USER)
  })

  it("returns null and clears the user on a non-OK response", async () => {
    useAuthStore.getState().setUser(USER)
    stubFetchOk({ error: "boom" }, 500)

    const result = await useAuthStore.getState().refreshUser()

    expect(result).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().loading).toBe(false)
  })
})
