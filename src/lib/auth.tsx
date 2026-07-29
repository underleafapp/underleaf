import { useEffect, type ReactNode } from "react"
import { useAuthStore } from "./auth-store"
import type { User, WaitlistStatus } from "./auth-store"

export type { User, WaitlistStatus }

interface MeResponse {
  user: User | null
  waitlist: WaitlistStatus | null
}

let _initialAuthCheck: Promise<User | null> | null = null

export function resetInitialAuthCheck(): void {
  _initialAuthCheck = null
}

export function getInitialAuthCheck(): Promise<User | null> {
  if (!_initialAuthCheck) {
    _initialAuthCheck = fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) return { user: null, waitlist: null } satisfies MeResponse
        return r.json() as Promise<MeResponse>
      })
      .then((data) => data.user ?? null)
      .catch(() => null)
  }
  return _initialAuthCheck
}

export async function claimSession(sessionId: string): Promise<void> {
  try {
    await fetch("/api/auth/claim-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
      credentials: "same-origin",
    })
  } catch (err) {
    console.warn("[auth] claimSession failed:", err instanceof Error ? err.message : String(err))
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const initAuth = useAuthStore((s) => s.initAuth)

  useEffect(() => {
    initAuth()
  }, [initAuth])

  return <>{children}</>
}

export function useAuth() {
  const user = useAuthStore((s) => s.user)
  const loading = useAuthStore((s) => s.loading)
  const effectiveUserId = useAuthStore((s) => s.effectiveUserId)
  const signOut = useAuthStore((s) => s.signOut)
  const refreshUser = useAuthStore((s) => s.refreshUser)
  const isNewUser = useAuthStore((s) => s.isNewUser)
  const clearIsNewUser = useAuthStore((s) => s.clearIsNewUser)
  const waitlist = useAuthStore((s) => s.waitlist)
  return { user, loading, effectiveUserId, signOut, refreshUser, isNewUser, clearIsNewUser, waitlist }
}
