import { useEffect } from "react"
import { useAuthStore } from "@/lib/auth-store"
import { queryClient } from "@/lib/query-client"
import { changeFeed } from "./client"

export const TEMPLATES_CHANGED_EVENT = "underleaf:templates-changed"
export function useApplicationChangeFeed(): void {
  const accountId = useAuthStore(state => state.user?.id)
  useEffect(() => {
    if (!accountId) return
    const unsubscribe = changeFeed.subscribe(accountId, async page => {
      if (page.resetRequired || page.changes.some(event => event.type.startsWith("document."))) await queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      if (page.resetRequired || page.changes.some(event => event.type.startsWith("template."))) window.dispatchEvent(new Event(TEMPLATES_CHANGED_EVENT))
    })
    const resume = () => changeFeed.resume()
    document.addEventListener("visibilitychange", resume)
    window.addEventListener("online", resume)
    window.addEventListener("focus", resume)
    return () => {
      unsubscribe()
      document.removeEventListener("visibilitychange", resume)
      window.removeEventListener("online", resume)
      window.removeEventListener("focus", resume)
    }
  }, [accountId])
}
