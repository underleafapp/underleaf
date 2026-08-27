import { create } from "zustand"
import { toast } from "sonner"
import { getUserId } from "@/lib/utils"
import { applyUserOnboardingState } from "@/lib/onboarding"
import { logger } from "@/lib/client-logger"
import { captureSentryExceptionDeferred } from "@/lib/report-error"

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

// A persistently failing session migration runs on every boot. Retrying every
// boot is desirable (the migration heals when storage does), but reporting
// every attempt to Sentry would burn quota with one event per user per boot —
// so reporting is throttled per failure kind, while logging still fires.
// The throttle markers live in localStorage, so they are per-browser, not
// per-user: on a shared device, one user's failure inside another user's
// window suppresses that user's Sentry event. Accepted tradeoff — logging
// still fires for every failure, and localStorage has no per-user keying at
// this layer.
const MIGRATE_REPORT_PREFIX = "underleaf:migrate-report"
const MIGRATE_REPORT_THROTTLE_MS = 6 * 60 * 60 * 1000
const MIGRATE_FAILURE_KINDS = ["status", "incomplete", "exception"] as const

function reportMigrateFailure(kind: (typeof MIGRATE_FAILURE_KINDS)[number], error: Error): void {
  if (!shouldReportMigrateFailure(kind)) return
  captureSentryExceptionDeferred(error, { context: "migrateSessions" })
}

function shouldReportMigrateFailure(kind: string): boolean {
  try {
    const key = `${MIGRATE_REPORT_PREFIX}:${kind}`
    const last = Number(localStorage.getItem(key))
    const now = Date.now()
    if (last && now - last < MIGRATE_REPORT_THROTTLE_MS) return false
    localStorage.setItem(key, String(now))
    return true
  } catch {
    // localStorage unavailable: don't throttle (and don't crash).
    return true
  }
}

export function clearMigrateFailureReports(): void {
  try {
    for (const kind of MIGRATE_FAILURE_KINDS) {
      localStorage.removeItem(`${MIGRATE_REPORT_PREFIX}:${kind}`)
    }
  } catch {}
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

async function migrateSessions(anonymousId: string): Promise<void> {
  try {
    const res = await fetch("/api/sessions/migrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anonymousId }),
      credentials: "same-origin",
    })
    if (!res.ok) {
      logger.warn(`[auth] migrateSessions returned ${res.status}`)
      reportMigrateFailure("status", new Error(`migrateSessions returned ${res.status}`))
      return
    }
    // A skipped or partially failed draft migration leaves the anonymous
    // drafts intact but unowned by the signed-in account; surface it so the
    // failure is detectable and can be retried on the next init.
    const body = await res.json() as { draftsSkipped?: boolean; draftsFailed?: string[] }
    if (body.draftsSkipped || (body.draftsFailed && body.draftsFailed.length > 0)) {
      const detail = body.draftsSkipped
        ? "drafts migration skipped"
        : `${body.draftsFailed?.length ?? 0} draft(s) failed to migrate`
      logger.warn(`[auth] migrateSessions incomplete: ${detail}`, { draftsFailed: body.draftsFailed })
      reportMigrateFailure("incomplete", new Error(`migrateSessions incomplete: ${detail}`))
      return
    }
    // A full success means any previous failure was transient: reset the
    // throttle so a new, distinct failure is reported promptly.
    clearMigrateFailureReports()
  } catch (err) {
    logger.warn(`[auth] migrateSessions failed: ${err instanceof Error ? err.message : String(err)}`)
    reportMigrateFailure("exception", err instanceof Error ? err : new Error(String(err)))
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

    if (data.user && anonymousId !== data.user.id) {
      migrateSessions(anonymousId).catch((err) => {
        logger.warn("[auth] migrateSessions unhandled rejection", { error: err instanceof Error ? err.message : String(err) })
        reportMigrateFailure("exception", err instanceof Error ? err : new Error(String(err)))
      })
    }

    set({ user: data.user, loading: false, effectiveUserId: data.user ? data.user.id : anonymousId })
    applyUserOnboardingState(data.user)
  },
}))
