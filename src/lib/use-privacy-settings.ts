import { useState, useCallback, useEffect } from "react"

const DRAFT_SYNC_KEY = "underleaf:privacy:draft-sync"

function readDraftSync(): boolean {
  try {
    const raw = localStorage.getItem(DRAFT_SYNC_KEY)
    return raw !== null ? raw === "true" : true
  } catch {
    return true
  }
}

export function usePrivacySettings() {
  const [draftSync, setDraftSyncState] = useState(readDraftSync)

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_SYNC_KEY, String(draftSync))
    } catch {}
  }, [draftSync])

  const setDraftSync = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    setDraftSyncState((prev) => {
      const next = typeof val === "function" ? val(prev) : val
      return next
    })
  }, [])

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
