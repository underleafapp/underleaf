import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react"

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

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
        setUser(data.user ?? null)
      } catch {
        setUser(null)
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  const signOut = useCallback(async () => {
    await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    setUser(null)
  }, [])

  return (
    <AuthContext value={{ user, loading, signOut }}>
      {children}
    </AuthContext>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
