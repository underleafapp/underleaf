import { create } from "zustand"
import { toast } from "sonner"
import { getUserId } from "@/lib/utils"
import { applyUserOnboardingState } from "@/lib/onboarding"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"
import { queryClient } from "@/lib/query-client"
import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"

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
    const res = await fetch(getApiUrl("/api/auth/me"), {
      credentials: isDesktop() ? "include" : "same-origin",
    })
    if (!res.ok) return { user: null }
    return await res.json() as MeResponse
  } catch {
    return { user: null }
  }
}

function clearIdentityBoundQueries(): void {
  // These lists are account-owned. Removing them instead of merely marking
  // them stale prevents an anonymous or prior account result flashing while
  // their replacement request is in flight.
  queryClient.removeQueries({ queryKey: ["draft-metas"] })
  queryClient.removeQueries({ queryKey: ["folders"] })
  queryClient.removeQueries({ queryKey: ["usage-history"] })
  queryClient.removeQueries({ queryKey: ["subscription"] })
  queryClient.removeQueries({ queryKey: ["chat-sessions"] })
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  effectiveUserId: getUserId(),

  setUser: (user) => {
    const effectiveUserId = user ? user.id : getUserId()
    if (get().effectiveUserId !== effectiveUserId) clearIdentityBoundQueries()
    set({ user, effectiveUserId })
  },
  setLoading: (loading) => set({ loading }),

  signOut: async () => {
    try {
      await fetch(getApiUrl("/api/auth/signout"), {
        method: "POST",
        credentials: isDesktop() ? "include" : "same-origin",
      })
    } catch (err) {
      logger.warn(`[auth] signOut failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryExceptionDeferred(err instanceof Error ? err : new Error(String(err)), { context: "signOut" })
    }
    applyUserOnboardingState(null)
    get().setUser(null)
    void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
    void queryClient.invalidateQueries({ queryKey: ["folders"] })
    queryClient.removeQueries({ queryKey: ["draft-metas"] })
    queryClient.removeQueries({ queryKey: ["folders"] })
  },

  refreshUser: async () => {
    set({ loading: true })
    const data = await fetchFullUser()
    get().setUser(data.user)
    set({ loading: false })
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

    if (get().effectiveUserId !== (data.user ? data.user.id : anonymousId)) clearIdentityBoundQueries()
    set({ user: data.user, loading: false, effectiveUserId: data.user ? data.user.id : anonymousId })
    applyUserOnboardingState(data.user)
  },
}))
