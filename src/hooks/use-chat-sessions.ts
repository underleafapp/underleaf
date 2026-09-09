import { useQuery } from "@tanstack/react-query"
import { getApiUrl } from "@/lib/api-url"
import { isDesktop } from "@/lib/desktop-env"
import { useAuth } from "@/lib/auth"
import type { SessionListItem } from "@/types/session"

async function loadChatSessions(draftId?: string): Promise<SessionListItem[]> {
  const url = draftId
    ? `/api/sessions?draftId=${encodeURIComponent(draftId)}&limit=500`
    : "/api/sessions?limit=500"
  const response = await fetch(getApiUrl(url), {
    credentials: isDesktop() ? "include" : "same-origin",
  })
  if (!response.ok) {
    throw new Error(`Failed to load sessions: ${response.status} ${response.statusText}`)
  }
  const data = (await response.json()) as unknown
  if (!Array.isArray(data)) return []

  return data.filter((session): session is SessionListItem => {
    if (!session || typeof session !== "object") return false
    const item = session as Partial<SessionListItem>
    return typeof item.id === "string" && typeof item.title === "string" && typeof item.updatedAt === "number"
  })
}

/** Lists the conversations owned by the signed-in user for the sidebar tree. */
export function useChatSessions(draftId?: string) {
  const { user } = useAuth()

  return useQuery({
    queryKey: ["chat-sessions", user?.id ?? "anonymous", draftId ?? "all"],
    queryFn: () => loadChatSessions(draftId),
    enabled: Boolean(user?.id),
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  })
}
