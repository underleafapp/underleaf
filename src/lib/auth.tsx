import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react"
import { getUserId } from "@/lib/utils"

interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
}

interface AuthContext {
  user: User | null
  loading: boolean
  effectiveUserId: string
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContext | null>(null)

async function claimSession(sessionId: string): Promise<void> {
  await fetch("/api/auth/claim-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
    credentials: "same-origin",
  })
}

async function migrateSessions(anonymousId: string): Promise<void> {
  await fetch("/api/sessions/migrate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ anonymousId }),
    credentials: "same-origin",
  })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const effectiveUserId = user ? user.id : getUserId()
  const anonymousId = getUserId()

  useEffect(() => {
    (async () => {
      // Handle session claim from OAuth callback redirect
      const params = new URLSearchParams(window.location.search)
      const sessionToken = params.get("session")
      if (sessionToken) {
        await claimSession(sessionToken)
        // Clean up the URL without reload
        const url = new URL(window.location.href)
        url.searchParams.delete("session")
        window.history.replaceState({}, "", url.toString())
      }

      try {
        const res = await fetch("/api/auth/me", { credentials: "same-origin" })
        const data = await res.json()
        const authedUser = data.user ?? null
        setUser(authedUser)

        // Migrate anonymous sessions to authenticated user
        if (authedUser && anonymousId !== authedUser.id) {
          migrateSessions(anonymousId).catch(() => {})
        }
      } catch {
        setUser(null)
      } finally {
        setLoading(false)
      }
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const signOut = useCallback(async () => {
    await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    setUser(null)
  }, [])

  return (
    <AuthContext value={{ user, loading, effectiveUserId, signOut }}>
      {children}
    </AuthContext>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
