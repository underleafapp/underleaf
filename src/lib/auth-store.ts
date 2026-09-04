import { create } from "zustand"
import { toast } from "sonner"
import { getUserId } from "@/lib/utils"
import { applyUserOnboardingState } from "@/lib/onboarding"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { queryClient } from "@/lib/query-client"

export interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
  whitelisted?: number
  onboarding_completed_at?: number | null
}

interface MeResponse {
  user: User | null
}

export interface AuthState {
  user: User | null
  loading: boolean
  effectiveUserId: string

  setUser: (user: User | null) => void
  setLoading: (loading: boolean) => void
  signOut: () => Promise<void>
  refreshUser: () => Promise<User | null>
  initAuth: () => Promise<void>
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled. Please try again.",
  invalid_state: "Sign-in session expired. Please try again.",
  provider: "Sign-in failed. Please try again.",
}

async function fetchFullUser(): Promise<MeResponse> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" })
    if (!res.ok) return { user: null }
    return await res.json() as MeResponse
  } catch {
    return { user: null }
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,
  effectiveUserId: getUserId(),

  setUser: (user) => set({ user, effectiveUserId: user ? user.id : getUserId() }),
  setLoading: (loading) => set({ loading }),

  signOut: async () => {
    try {
      await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    } catch (err) {
      logger.warn(`[auth] signOut failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "signOut" })
    }
    applyUserOnboardingState(null)
    set({ user: null, effectiveUserId: getUserId() })
    void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
    void queryClient.invalidateQueries({ queryKey: ["folders"] })
    queryClient.removeQueries({ queryKey: ["draft-metas"] })
    queryClient.removeQueries({ queryKey: ["folders"] })
  },

  refreshUser: async () => {
    set({ loading: true })
    const data = await fetchFullUser()
    set({ user: data.user, loading: false, effectiveUserId: data.user ? data.user.id : getUserId() })
    applyUserOnboardingState(data.user)
    return data.user
  },

  initAuth: async () => {
    const params = new URLSearchParams(window.location.search)

    const authError = params.get("auth_error")
    if (authError) {
      toast.error(AUTH_ERROR_MESSAGES[authError] ?? AUTH_ERROR_MESSAGES.provider)
    }

    if (params.has("is_new") || params.has("auth_error")) {
      const url = new URL(window.location.href)
      url.searchParams.delete("is_new")
      url.searchParams.delete("auth_error")
      window.history.replaceState({}, "", url.toString())
    }

    const anonymousId = getUserId()
    const data = await fetchFullUser()

    set({ user: data.user, loading: false, effectiveUserId: data.user ? data.user.id : anonymousId })
    applyUserOnboardingState(data.user)
  },
}))

export function clearMigrateFailureReports(): void {}
