let cachedUser: unknown = undefined
let pendingFetch: Promise<unknown> | null = null

export async function fetchUser(): Promise<{ id: string; email: string; name: string | null; avatar_url: string | null; plan: string } | null> {
  if (cachedUser !== undefined) return cachedUser as any
  if (pendingFetch) return pendingFetch as any
  pendingFetch = fetch("/api/auth/me", { credentials: "same-origin" })
    .then(r => r.json())
    .then(d => { cachedUser = d.user ?? null; pendingFetch = null; return cachedUser })
    .catch(() => { cachedUser = null; pendingFetch = null; return null })
  return pendingFetch as any
}

export function clearUserCache(): void {
  cachedUser = undefined
  pendingFetch = null
}
