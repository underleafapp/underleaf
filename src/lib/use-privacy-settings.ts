import { useLocalStorage } from "usehooks-ts"

const DRAFT_SYNC_KEY = "underleaf:privacy:draft-sync"

export function usePrivacySettings() {
  const [draftSync, setDraftSync] = useLocalStorage<boolean>(DRAFT_SYNC_KEY, true)
  return { draftSync, setDraftSync }
}

export function isDraftSyncEnabled(): boolean {
  try {
    const raw = localStorage.getItem(DRAFT_SYNC_KEY)
    return raw !== null ? raw === "true" : true
  } catch {
    return true
  }
}
