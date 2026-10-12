import { changeFeedPageSchema } from "@underleaf/contracts/agent/change-feed"
import { apiRequestParsed } from "@/lib/api-client"
import { useAuthStore } from "@/lib/auth-store"
import { logger } from "@/lib/client-logger"
import { ChangeFeedManager } from "./manager"

export const changeFeed = new ChangeFeedManager({
  read: (cursor, signal) => apiRequestParsed(`/api/changes?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, changeFeedPageSchema, { signal, timeoutMs: 10_000 }),
  active: accountId => useAuthStore.getState().user?.id === accountId,
  available: () => document.visibilityState !== "hidden" && navigator.onLine,
  report: error => logger.warn("Changes could not be refreshed", { message: error instanceof Error ? error.message : "Unknown refresh error" }),
})
