import { useEffect } from "react"
import { useDocumentStore } from "@/editor/document/store"

/** One brief activity label for a committed refresh, never a polling toast. */
export function ExternalChangeIndicator() {
  const change = useDocumentStore(state => state.externalChange)
  useEffect(() => {
    if (!change) return
    const timer = setTimeout(() => {
      const store = useDocumentStore.getState()
      if (store.externalChange === change) store.setExternalChange(null)
    }, 6_000)
    return () => clearTimeout(timer)
  }, [change])
  if (!change) return null
  return <span role="status" title={`Saved version ${change.version}${change.operationId ? ` · ${change.operationId}` : ""}`} className="block truncate text-[10px] font-normal text-muted-foreground">Updated from {change.actor}</span>
}
