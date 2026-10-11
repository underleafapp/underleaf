import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { useDocumentStore } from "@/editor/document/store"
import { createDocumentToolService } from "./service"
import type { DocumentToolService, ToolActivity, ToolDocumentPort } from "./types"
import { registerWebMCPDocumentTools } from "./browser-adapter"
import { canUseLocalAgentConnection, getTopLevelModelContext } from "./model-context"
import { agentRuntime } from "./runtime"

export type LiveDocumentToolPortFactory = (canEdit: () => boolean) => ToolDocumentPort

export interface LiveDocumentToolsState {
  registered: boolean
  registrationError: string | null
  activity: ToolActivity | null
  stop: () => void
}

/** Automatically expose the active editor; identity and revision guards remain. */
export function useLiveDocumentTools(documentId: string, createPort: LiveDocumentToolPortFactory): LiveDocumentToolsState {
  const activeDocumentIdRef = useRef(documentId)
  activeDocumentIdRef.current = documentId
  const serviceRef = useRef<DocumentToolService | null>(null)
  const [registered, setRegistered] = useState(false)
  const [registrationError, setRegistrationError] = useState<string | null>(null)
  const [activity, setActivity] = useState<ToolActivity | null>(null)

  useEffect(() => {
    setRegistered(false)
    setRegistrationError(null)
    setActivity(null)
    const target = getTopLevelModelContext()
    if (!target && !canUseLocalAgentConnection()) return
    let active = true
    const isCurrent = () => {
      const state = useDocumentStore.getState()
      return active && activeDocumentIdRef.current === documentId
        && state.isLoaded && !state.errorReason && state.id === documentId
    }
    const port = createPort(isCurrent)
    const service = createDocumentToolService(port)
    const unbind = agentRuntime.bindEditor({ service, port, isCurrent })
    serviceRef.current = service
    const unsubscribe = service.subscribe((next) => {
      if (!isCurrent()) return
      setActivity(next)
      if (next?.result?.applied && !next.result.saved) {
        toast.error("The assistant's changes are applied, but saving needs attention.", { id: `document-tools-${next.id}` })
      }
    })
    const registration = registerWebMCPDocumentTools(agentRuntime, target, isCurrent)
    void registration.ready.then((result) => {
      if (!active || activeDocumentIdRef.current !== documentId) return
      setRegistered(result.supported)
      if (!result.supported && result.error) {
        setRegistrationError(result.error)
        toast.error(result.error, { id: "document-tools-registration" })
      }
    })
    return () => {
      active = false
      unbind()
      unsubscribe()
      if (serviceRef.current === service) serviceRef.current = null
      void registration.dispose()
      service.dispose()
    }
  }, [documentId, createPort])

  const stop = useCallback(() => agentRuntime.cancel(), [])
  return { registered, registrationError, activity, stop }
}
