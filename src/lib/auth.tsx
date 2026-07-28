import { createContext, useContext, useState, useEffect, type ReactNode } from "react"
import { getUserId } from "@/lib/utils"
import { toast } from "sonner"

interface User {
  id: string
  email: string
  name: string | null
  avatar_url: string | null
  plan: string
  whitelisted?: number
}

export interface WaitlistStatus {
  access_granted: boolean
  position: number | null
  status: string | null
  referral_code: string | null
}

interface AuthContext {
  user: User | null
  loading: boolean
  effectiveUserId: string
  signOut: () => Promise<void>
  refreshUser: () => Promise<User | null>
  isNewUser: boolean
  clearIsNewUser: () => void
  waitlist: WaitlistStatus | null
}

const AuthContext = createContext<AuthContext | null>(null)

export async function claimSession(sessionId: string): Promise<void> {
  await fetch("/api/auth/claim-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
    credentials: "same-origin",
  })
}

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

async function migrateSessions(anonymousId: string): Promise<void> {
  await fetch("/api/sessions/migrate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ anonymousId }),
    credentials: "same-origin",
  })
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [isNewUser, setIsNewUser] = useState(false)
  const [waitlist, setWaitlist] = useState<WaitlistStatus | null>(null)

  const effectiveUserId = user ? user.id : getUserId()
  const anonymousId = getUserId()
  const clearIsNewUser = () => setIsNewUser(false)

  const refreshUser = async (): Promise<User | null> => {
    setLoading(true)
    const data = await fetchFullUser()
    setUser(data.user)
    setWaitlist(data.waitlist)
    setLoading(false)
    return data.user
  }

  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(window.location.search)
      const sessionToken = params.get("session")
      if (sessionToken) {
        const isNewParam = params.get("is_new") === "true"
        if (isNewParam) {
          setIsNewUser(true)
        }
        await claimSession(sessionToken)
        const url = new URL(window.location.href)
        url.searchParams.delete("session")
        url.searchParams.delete("is_new")
        window.history.replaceState({}, "", url.toString())
      }

      const data = await fetchFullUser()
      setUser(data.user)
      setWaitlist(data.waitlist)

      const justSignedIn = sessionStorage.getItem("underleaf_just_signed_in") === "true"
      if (justSignedIn) {
        sessionStorage.removeItem("underleaf_just_signed_in")
        if (data.waitlist && !data.waitlist.access_granted && data.waitlist.position) {
          toast.success(`You're #${data.waitlist.position} on the waitlist!`)
        }
      }

      if (data.user && anonymousId !== data.user.id) {
        migrateSessions(anonymousId).catch((err) => {
          console.warn("[auth] session migration failed:", err)
        })
      }

      setLoading(false)
    })()
  }, [])

  const signOut = async () => {
    await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" })
    setUser(null)
    setWaitlist(null)
  }

  return (
    <AuthContext value={{ user, loading, effectiveUserId, signOut, refreshUser, isNewUser, clearIsNewUser, waitlist }}>
      {children}
    </AuthContext>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
