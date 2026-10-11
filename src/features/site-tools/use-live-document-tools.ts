import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useDocumentStore } from "@/editor/document/store"
import { createDocumentToolService } from "./service"
import type { DocumentToolService, ToolActivity, ToolDocumentPort, ToolServiceResult } from "./types"
import { registerWebMCPDocumentTools } from "./browser-adapter"
import { getTopLevelModelContext } from "./model-context"

export type LiveDocumentToolPortFactory = (canEdit: () => boolean) => ToolDocumentPort

export interface LiveDocumentToolsState {
  supported: boolean
  connected: boolean
  registered: boolean
  editingEnabled: boolean
  registrationError: string | null
  activity: ToolActivity | null
  review: ToolServiceResult | null
  undoRevision: string | null
  setConnected: (connected: boolean) => void
  setEditingEnabled: (enabled: boolean) => void
  stop: () => void
  reviewChanges: () => Promise<ToolServiceResult | null>
  undoChanges: () => Promise<ToolServiceResult | null>
}

/** Owns the page registration lifetime, edit consent, and service subscription. */
export function useLiveDocumentTools(
  documentId: string,
  createPort: LiveDocumentToolPortFactory,
): LiveDocumentToolsState {
  const connectionRef = useRef(false)
  const editingRef = useRef(false)
  const connectionDocumentIdRef = useRef<string | null>(null)
  const activeDocumentIdRef = useRef(documentId)
  if (activeDocumentIdRef.current !== documentId) {
    // Revoke retained callbacks synchronously during navigation, before React
    // runs the effects that unregister the old page's tools.
    activeDocumentIdRef.current = documentId
    connectionDocumentIdRef.current = null
    connectionRef.current = false
    editingRef.current = false
  }
  const [supported, setSupported] = useState(() => getTopLevelModelContext() !== null)
  const [connected, setConnectedState] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [editingEnabled, setEditingEnabledState] = useState(false)
  const [registrationError, setRegistrationError] = useState<string | null>(null)
  const [activity, setActivity] = useState<ToolActivity | null>(null)
  const [review, setReview] = useState<ToolServiceResult | null>(null)
  const [undoRevision, setUndoRevision] = useState<string | null>(null)
  const [serviceState, setServiceState] = useState<{ port: ToolDocumentPort; service: DocumentToolService } | null>(null)

  const port = useMemo(() => createPort(() => editingRef.current), [createPort, documentId])
  const service = connected && serviceState?.port === port ? serviceState.service : null

  useEffect(() => {
    setSupported(getTopLevelModelContext() !== null)
  }, [])

  useEffect(() => {
    if (!connected || !connectionRef.current || connectionDocumentIdRef.current !== documentId) {
      setServiceState(null)
      return
    }
    const nextService = createDocumentToolService(port)
    setActivity(null)
    setReview(null)
    setUndoRevision(null)
    setServiceState({ port, service: nextService })
    return () => nextService.dispose()
  }, [connected, documentId, port])

  useEffect(() => {
    setConnectedState(false)
    setRegistered(false)
    setEditingEnabledState(false)
    setRegistrationError(null)
    setActivity(null)
    setReview(null)
    setUndoRevision(null)
  }, [documentId])

  useEffect(() => {
    if (!service) return
    const refresh = () => {
      const next = service.getActivity() ?? null
      setActivity(next)
      const appliedRevision = next?.appliedRevision ?? next?.result?.appliedRevision
      const undoFinished = next?.toolName === "undoDocumentChanges"
        && (next.result?.applied || ["UNDO_STALE", "UNDO_UNAVAILABLE"].includes(next.result?.error?.code ?? ""))
      if (undoFinished) setUndoRevision(null)
      else if (appliedRevision) setUndoRevision(appliedRevision)
    }
    refresh()
    return service.subscribe(refresh)
  }, [service])

  const setEditingEnabled = useCallback((enabled: boolean) => {
    const permitted = enabled
      && connectionRef.current
      && connectionDocumentIdRef.current === documentId
      && registered
    editingRef.current = permitted
    setEditingEnabledState(permitted)
    if (!permitted) service?.cancel()
  }, [documentId, registered, service])

  const setConnected = useCallback((next: boolean) => {
    const permitted = next && activeDocumentIdRef.current === documentId
    connectionRef.current = permitted
    connectionDocumentIdRef.current = permitted ? documentId : null
    setConnectedState(permitted)
    setReview(null)
    setRegistrationError(null)
    if (!permitted) {
      setEditingEnabled(false)
      service?.cancel()
    }
  }, [documentId, service, setEditingEnabled])

  useEffect(() => {
    if (!connected || !service || !connectionRef.current || connectionDocumentIdRef.current !== documentId) return
    connectionRef.current = true
    const target = getTopLevelModelContext()
    if (!target) {
      connectionRef.current = false
      setConnectedState(false)
      setRegistered(false)
      setSupported(false)
      setRegistrationError("This browser does not support WebMCP on the active page.")
      return
    }

    let mounted = true
    const registration = registerWebMCPDocumentTools(
      service,
      target,
      () => {
        const state = useDocumentStore.getState()
        return connectionRef.current
          && connectionDocumentIdRef.current === documentId
          && state.isLoaded
          && !state.errorReason
          && state.id === documentId
      },
    )
    void registration.ready.then((result) => {
      if (!mounted || connectionDocumentIdRef.current !== documentId) return
      setRegistered(result.supported)
      if (!result.supported) {
        connectionRef.current = false
        setConnectedState(false)
        setRegistrationError(result.error ?? "The browser could not register document tools.")
      }
    })

    return () => {
      mounted = false
      connectionRef.current = false
      registration.dispose()
      service.cancel()
      setRegistered(false)
    }
  }, [connected, documentId, service])

  const stop = useCallback(() => service?.cancel(), [service])

  const reviewChanges = useCallback(async () => {
    if (!connectionRef.current || !service) return null
    try {
      const result = await service.execute("showChanges", {})
      setReview(result)
      return result
    } catch (error) {
      const result = {
        success: false,
        toolName: "showChanges",
        error: { code: "REVIEW_FAILED", message: error instanceof Error ? error.message : "Unable to review changes." },
      } satisfies ToolServiceResult
      setReview(result)
      return result
    }
  }, [service])

  const undoChanges = useCallback(async () => {
    if (!connectionRef.current || !service) return null
    const expectedAppliedRevision = undoRevision ?? activity?.appliedRevision ?? activity?.result?.appliedRevision
    if (!expectedAppliedRevision) return null
    try {
      const result = await service.execute("undoDocumentChanges", { expectedAppliedRevision })
      if (result.success) {
        setReview(null)
        setUndoRevision(null)
        setActivity(service.getActivity() ?? null)
      }
      return result
    } catch (error) {
      return {
        success: false,
        toolName: "undoDocumentChanges",
        error: { code: "UNDO_FAILED", message: error instanceof Error ? error.message : "Unable to undo document changes." },
      } satisfies ToolServiceResult
    }
  }, [activity, service, undoRevision])

  return {
    supported,
    connected,
    registered,
    editingEnabled,
    registrationError,
    activity,
    review,
    undoRevision,
    setConnected,
    setEditingEnabled,
    stop,
    reviewChanges,
    undoChanges,
  }
}
