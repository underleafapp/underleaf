import { create } from "zustand"
import { getUserId } from "@/lib/utils"
import { applyUserOnboardingState } from "@/lib/onboarding"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { toast } from "sonner"

export interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
  whitelisted?: number
  onboarding_completed_at?: number | null
}

export interface WaitlistStatus {
  access_granted: boolean
  position: number | null
  status: string | null
}

interface MeResponse {
  user: User | null
  waitlist: WaitlistStatus | null
}

export interface AuthState {
  user: User | null
  loading: boolean
  isNewUser: boolean
  waitlist: WaitlistStatus | null
  effectiveUserId: string

  setUser: (user: User | null) => void
  setLoading: (loading: boolean) => void
  setIsNewUser: (v: boolean) => void
  clearIsNewUser: () => void
  setWaitlist: (waitlist: WaitlistStatus | null) => void
  signOut: () => Promise<void>
  refreshUser: () => Promise<User | null>
  initAuth: () => Promise<void>
}

async function fetchFullUser(): Promise<MeResponse> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    if (!res.ok) return { user: null, waitlist: null }
    return await res.json() as MeResponse
  } catch {
    return { user: null, waitlist: null }
  }
}

async function claimSession(sessionId: string): Promise<void> {
  try {
    await fetch("/api/auth/claim-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
      credentials: "same-origin",
    })
  } catch (err) {
    logger.warn(`[auth] claimSession failed: ${err instanceof Error ? err.message : String(err)}`)
    captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "claimSession" })
  }
}

async function migrateSessions(anonymousId: string): Promise<void> {
  try {
    await fetch("/api/sessions/migrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anonymousId }),
      credentials: "same-origin",
    })
  } catch (err) {
    logger.warn(`[auth] migrateSessions failed: ${err instanceof Error ? err.message : String(err)}`)
    captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "migrateSessions" })
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,
  isNewUser: false,
  waitlist: null,
  effectiveUserId: getUserId(),

  setUser: (user) => set({ user, effectiveUserId: user ? user.id : getUserId() }),
  setLoading: (loading) => set({ loading }),
  setIsNewUser: (isNewUser) => set({ isNewUser }),
  clearIsNewUser: () => set({ isNewUser: false }),
  setWaitlist: (waitlist) => set({ waitlist }),

  signOut: async () => {
    try {
      await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    } catch (err) {
      logger.warn(`[auth] signOut failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "signOut" })
    }
    applyUserOnboardingState(null)
    set({ user: null, waitlist: null, effectiveUserId: getUserId() })
  },

  refreshUser: async () => {
    set({ loading: true })
    const data = await fetchFullUser()
    set({ user: data.user, waitlist: data.waitlist, loading: false })
    applyUserOnboardingState(data.user)
    return data.user
  },

  initAuth: async () => {
    const params = new URLSearchParams(window.location.search)
    const sessionToken = params.get("session")
    if (sessionToken) {
      const isNewParam = params.get("is_new") === "true"
      if (isNewParam) {
        set({ isNewUser: true })
      }
      await claimSession(sessionToken)
      const url = new URL(window.location.href)
      url.searchParams.delete("session")
      url.searchParams.delete("is_new")
      window.history.replaceState({}, "", url.toString())
    }

    const anonymousId = getUserId()
    const data = await fetchFullUser()

    const justSignedIn = sessionStorage.getItem("underleaf_just_signed_in") === "true"
    if (justSignedIn) {
      sessionStorage.removeItem("underleaf_just_signed_in")
      if (data.waitlist && !data.waitlist.access_granted && data.waitlist.position) {
        toast.success(`You're #${data.waitlist.position} on the waitlist!`)
      }
    }

    if (data.user && anonymousId !== data.user.id) {
      migrateSessions(anonymousId).catch((err) => {
        logger.warn("[auth] migrateSessions unhandled rejection", { error: err instanceof Error ? err.message : String(err) })
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "migrateSessions" })
      })
    }

    set({ user: data.user, waitlist: data.waitlist, loading: false })
    applyUserOnboardingState(data.user)
  },
}))
