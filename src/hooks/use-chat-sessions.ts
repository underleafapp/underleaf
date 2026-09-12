import { useQuery } from "@tanstack/react-query"
import { apiClient } from "@/lib/api-client"
import { useAuth } from "@/lib/auth"
import type { SessionListItem } from "@/types/session"

async function loadChatSessions(draftId?: string): Promise<SessionListItem[]> {
  return apiClient.sessions.list(draftId)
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
