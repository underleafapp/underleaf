import { useEffect, type ReactNode } from "react"
import { useAuthStore } from "./auth-store"
import type { User } from "./auth-store"
import { apiClient } from "./api-client"

export type { User }

let _initialAuthCheck: Promise<User | null> | null = null

export function resetInitialAuthCheck(): void {
  _initialAuthCheck = null
}

export function getInitialAuthCheck(): Promise<User | null> {
  if (!_initialAuthCheck) {
    const check = apiClient.auth.me()
      .then((data) => data.user ?? null)
      .catch(() => null)
    _initialAuthCheck = check.then((user) => {
      if (!user) _initialAuthCheck = null
      return user
    })
  }
  return _initialAuthCheck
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
  return { user, loading, effectiveUserId, signOut, refreshUser }
}
