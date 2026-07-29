import { describe, it, expect, beforeEach } from "vitest"
import { useAuthStore } from "./auth-store"

function resetStore() {
  useAuthStore.setState({
    user: null,
    loading: false,
    isNewUser: false,
    waitlist: null,
    effectiveUserId: "test-anonymous-id",
  })
}

beforeEach(() => {
  resetStore()
})

describe("auth-store", () => {
  it("initializes with default state", () => {
    resetStore()
    const s = useAuthStore.getState()
    expect(s.user).toBeNull()
    expect(s.loading).toBe(false)
    expect(s.isNewUser).toBe(false)
    expect(s.waitlist).toBeNull()
    expect(s.effectiveUserId).toBe("test-anonymous-id")
  })

  it("setUser updates user and effectiveUserId", () => {
    const user = { id: "user-1", email: "test@test.com", name: null, avatar_url: null, plan: "free" }
    useAuthStore.getState().setUser(user)
    const s = useAuthStore.getState()
    expect(s.user).toEqual(user)
    expect(s.effectiveUserId).toBe("user-1")
  })

  it("setUser with null resets effectiveUserId", () => {
    const user = { id: "user-1", email: "test@test.com", name: null, avatar_url: null, plan: "free" }
    useAuthStore.getState().setUser(user)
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

  it("setIsNewUser and clearIsNewUser work", () => {
    useAuthStore.getState().setIsNewUser(true)
    expect(useAuthStore.getState().isNewUser).toBe(true)
    useAuthStore.getState().clearIsNewUser()
    expect(useAuthStore.getState().isNewUser).toBe(false)
  })

  it("setWaitlist updates waitlist", () => {
    const w = { access_granted: false, position: 42, status: "pending" }
    useAuthStore.getState().setWaitlist(w)
    expect(useAuthStore.getState().waitlist).toEqual(w)
  })
})
