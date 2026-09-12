import { useCallback, useEffect, useRef, useState } from "react"
import { getApiUrl } from "@/lib/api-url"
import type {
  CanonicalAttachment,
  QueuedSubmission,
  TurnSteer,
  AgentReasoningEffort,
} from "@/contracts/agent/protocol"

export type AgentQueueTurnPhase = "idle" | "queued" | "running" | "waiting_user" | "waiting_compile" | "waiting_continue" | "committing" | "completed" | "failed" | "cancelled"

const FOLLOWUP_MODE_KEY = "underleaf:agent:followup-mode"

export interface UseAgentQueueOptions {
  sessionId: string | null
  draftId: string | null
  effectiveUserId?: string
  activeTurnId: string | null
  turnPhase: AgentQueueTurnPhase
  hasDocumentConflict: boolean
  isExistingSession?: boolean
  onStartQueuedTurn: (submissionId?: string) => Promise<boolean>
}

export interface UseAgentQueueReturn {
  submissions: QueuedSubmission[]
  queueRevision: number
  isLoading: boolean
  isPromoting: boolean
  isDrainingPaused: boolean
  pauseReason: "conflict" | "turn_failed" | "turn_cancelled" | null
  lastFollowUpMode: "queue" | "steer"
  pendingSteers: TurnSteer[]
  lastRemovedItem: QueuedSubmission | null
  fetchQueue: () => Promise<void>
  enqueue: (
    text: string,
    attachments?: CanonicalAttachment[],
    modelPreference?: string,
    reasoningEffort?: AgentReasoningEffort,
  ) => Promise<{ ok: boolean; submission?: QueuedSubmission; error?: string }>
  editSubmission: (
    submissionId: string,
    updates: {
      message?: string
      attachments?: CanonicalAttachment[]
      modelPreference?: string
      reasoningEffort?: AgentReasoningEffort
    },
  ) => Promise<boolean>
  removeSubmission: (submissionId: string) => Promise<boolean>
  restoreSubmission: (submissionId: string) => Promise<boolean>
  reorderSubmissions: (orderedSubmissionIds: string[]) => Promise<boolean>
  steerActiveTurn: (
    input: string,
    attachments?: CanonicalAttachment[],
  ) => Promise<{
    ok: boolean
    error?: string
    rejectionReason?: "TURN_ALREADY_TERMINAL" | "NO_ACTIVE_TURN"
    steer?: TurnSteer
  }>
  setLastFollowUpMode: (mode: "queue" | "steer") => void
  promoteNext: (submissionId?: string, force?: boolean) => Promise<boolean>
  resumeDraining: () => void
  markSteerApplied: (steerId: string) => void
}

export function useAgentQueue({
  sessionId,
  draftId,
  effectiveUserId,
  activeTurnId,
  turnPhase,
  hasDocumentConflict,
  isExistingSession = true,
  onStartQueuedTurn,
}: UseAgentQueueOptions): UseAgentQueueReturn {
  const [submissions, setSubmissions] = useState<QueuedSubmission[]>([])
  const [queueRevision, setQueueRevision] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [isPromoting, setIsPromoting] = useState(false)
  const [isDrainingPaused, setIsDrainingPaused] = useState(false)
  const [pauseReason, setPauseReason] = useState<"conflict" | "turn_failed" | "turn_cancelled" | null>(null)
  const [pendingSteers, setPendingSteers] = useState<TurnSteer[]>([])
  const [lastRemovedItem, setLastRemovedItem] = useState<QueuedSubmission | null>(null)

  const [lastFollowUpMode, setLastFollowUpModeState] = useState<"queue" | "steer">(() => {
    try {
      const saved = localStorage.getItem(FOLLOWUP_MODE_KEY)
      if (saved === "steer" || saved === "queue") return saved
    } catch {}
    return "queue"
  })

  const setLastFollowUpMode = useCallback((mode: "queue" | "steer") => {
    setLastFollowUpModeState(mode)
    try {
      localStorage.setItem(FOLLOWUP_MODE_KEY, mode)
    } catch {}
  }, [])

  const contextRef = useRef({ key: "" })
  const contextKey = `${effectiveUserId ?? ""}:${sessionId ?? ""}`
  if (contextRef.current.key !== contextKey) {
    contextRef.current = { key: contextKey }
  }
  const promotingRef = useRef(false)
  const fetchSequenceRef = useRef(0)
  const prevTurnPhaseRef = useRef<AgentQueueTurnPhase | null>(null)
  const channelRef = useRef<BroadcastChannel | null>(null)

  useEffect(() => {
    setSubmissions([])
    setQueueRevision(0)
    setIsLoading(false)
    setPendingSteers([])
    setLastRemovedItem(null)
    setIsDrainingPaused(false)
    setPauseReason(null)
    setIsPromoting(false)
    promotingRef.current = false
    prevTurnPhaseRef.current = null
  }, [sessionId, effectiveUserId])

  const notifyBroadcast = useCallback(() => {
    if (channelRef.current && sessionId) {
      channelRef.current.postMessage({ type: "queue_updated", sessionId })
    }
  }, [sessionId])

  // Fetch queue from server
  const fetchQueue = useCallback(async () => {
    const requestContextKey = `${effectiveUserId ?? ""}:${sessionId ?? ""}`
    if (contextRef.current.key !== requestContextKey) return

    const context = contextRef.current
    const sequence = ++fetchSequenceRef.current
    const isCurrent = () =>
      context === contextRef.current && sequence === fetchSequenceRef.current

    if (!sessionId) {
      setSubmissions([])
      setQueueRevision(0)
      setIsLoading(false)
      return
    }

    try {
      setIsLoading(true)
      const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue`), {
        credentials: "same-origin",
        headers: effectiveUserId ? { "x-user-id": effectiveUserId } : {},
      })

      if (!isCurrent()) return
      if (!res.ok) {
        if (res.status === 404) {
          setSubmissions([])
          setQueueRevision(0)
        }
        return
      }

      const data = (await res.json()) as { queueRevision: number; submissions: QueuedSubmission[] }
      if (!isCurrent()) return
      if (typeof data.queueRevision === "number" && Array.isArray(data.submissions)) {
        setSubmissions(data.submissions)
        setQueueRevision(data.queueRevision)
      }
    } catch (err) {
      if (isCurrent()) console.warn("Failed to fetch agent queue:", err)
    } finally {
      if (isCurrent()) setIsLoading(false)
    }
  }, [effectiveUserId, sessionId])

  // BroadcastChannel for cross-tab queue sync. Keep this listener tied to the
  // current fetch callback so an account switch cannot leave it using stale auth.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return
    const channel = new BroadcastChannel("underleaf-agent-queue")
    channelRef.current = channel

    channel.onmessage = (event: MessageEvent) => {
      if (event.data?.type === "queue_updated" && event.data?.sessionId === sessionId) {
        void fetchQueue()
      }
    }

    return () => {
      channel.close()
      channelRef.current = null
    }
  }, [fetchQueue, sessionId])

  // Initial fetch and session change
  useEffect(() => {
    if (sessionId && isExistingSession) {
      void fetchQueue()
    }
  }, [fetchQueue, isExistingSession, sessionId])

  // Window focus listener to refresh queue
  useEffect(() => {
    const handleFocus = () => {
      void fetchQueue()
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [fetchQueue])

  // Watch for turn failures, cancellations, and conflicts to pause draining
  useEffect(() => {
    if (hasDocumentConflict) {
      setIsDrainingPaused(true)
      setPauseReason("conflict")
      return
    }

    const prevPhase = prevTurnPhaseRef.current
    prevTurnPhaseRef.current = turnPhase

    if (turnPhase === "failed" && prevPhase !== "failed") {
      setIsDrainingPaused(true)
      setPauseReason("turn_failed")
    } else if (turnPhase === "cancelled" && prevPhase !== "cancelled") {
      setIsDrainingPaused(true)
      setPauseReason("turn_cancelled")
    } else if (turnPhase === "idle" && pauseReason === "conflict") {
      setIsDrainingPaused(false)
      setPauseReason(null)
    }
  }, [hasDocumentConflict, pauseReason, turnPhase])

  // Explicit resume of draining
  const resumeDraining = useCallback(() => {
    setIsDrainingPaused(false)
    setPauseReason(null)
  }, [])

  // Enqueue a new submission
  const enqueue = useCallback(
    async (
      text: string,
      attachments?: CanonicalAttachment[],
      modelPreference?: string,
      reasoningEffort?: AgentReasoningEffort,
    ): Promise<{ ok: boolean; submission?: QueuedSubmission; error?: string }> => {
      if (!sessionId) {
        return { ok: false, error: "Session required to enqueue" }
      }

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) {
        return { ok: false, error: "Conversation changed" }
      }
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      const clientMessageId = `qm_${crypto.randomUUID()}`
      const optimisticItem: QueuedSubmission = {
        id: clientMessageId,
        sessionId,
        clientMessageId,
        message: text,
        attachments: attachments ?? [],
        modelPreference,
        reasoningEffort,
        position: submissions.length,
        status: "pending",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }

      // Optimistic update
      setSubmissions((prev) => [...prev, optimisticItem])

      try {
        const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue`), {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(effectiveUserId ? { "x-user-id": effectiveUserId } : {}),
          },
          body: JSON.stringify({
            clientMessageId,
            message: text,
            attachments,
            modelPreference,
            reasoningEffort,
          }),
        })

        if (!isCurrent()) return { ok: false, error: "Conversation changed" }
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string }
          // Revert optimistic update
          if (!isCurrent()) return { ok: false, error: "Conversation changed" }
          setSubmissions((prev) => prev.filter((item) => item.clientMessageId !== clientMessageId))
          return { ok: false, error: errData.error || "Failed to enqueue submission" }
        }

        const data = (await res.json().catch(() => ({}))) as {
          submission?: QueuedSubmission
          queueRevision?: number
        }
        if (!isCurrent()) return { ok: false, error: "Conversation changed" }
        const finalSubmission: QueuedSubmission = data?.submission ?? optimisticItem
        setSubmissions((prev) =>
          prev.map((item) => (item.clientMessageId === clientMessageId ? finalSubmission : item)),
        )
        if (typeof data?.queueRevision === "number") {
          setQueueRevision(data.queueRevision)
        }
        notifyBroadcast()
        return { ok: true, submission: finalSubmission }
      } catch (err) {
        if (!isCurrent()) return { ok: false, error: "Conversation changed" }
        setSubmissions((prev) => prev.filter((item) => item.clientMessageId !== clientMessageId))
        return { ok: false, error: String(err) }
      }
    },
    [effectiveUserId, notifyBroadcast, sessionId, submissions.length],
  )

  // Edit an existing pending submission
  const editSubmission = useCallback(
    async (
      submissionId: string,
      updates: {
        message?: string
        attachments?: CanonicalAttachment[]
        modelPreference?: string
        reasoningEffort?: AgentReasoningEffort
      },
    ): Promise<boolean> => {
      if (!sessionId) return false

      const targetSubmission = submissions.find((item) => item.id === submissionId)
      if (!targetSubmission || targetSubmission.sessionId !== sessionId) return false

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) return false
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      setSubmissions((prev) =>
        prev.map((item) => (item.id === submissionId ? { ...item, ...updates, updatedAt: Date.now() } : item)),
      )

      try {
        const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue/${submissionId}`), {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(effectiveUserId ? { "x-user-id": effectiveUserId } : {}),
          },
          body: JSON.stringify(updates),
        })

        if (!isCurrent()) return false
        if (!res.ok) {
          await fetchQueue()
          return false
        }

        const data = (await res.json()) as { submission: QueuedSubmission; queueRevision: number }
        if (!isCurrent()) return false
        setSubmissions((prev) => prev.map((item) => (item.id === submissionId ? data.submission : item)))
        setQueueRevision(data.queueRevision)
        notifyBroadcast()
        return true
      } catch {
        if (!isCurrent()) return false
        await fetchQueue()
        return false
      }
    },
    [effectiveUserId, fetchQueue, notifyBroadcast, sessionId, submissions],
  )

  // Remove a pending submission
  const removeSubmission = useCallback(
    async (submissionId: string): Promise<boolean> => {
      if (!sessionId) return false

      const itemToRemove = submissions.find((s) => s.id === submissionId)
      if (!itemToRemove || itemToRemove.sessionId !== sessionId) return false

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) return false
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      setLastRemovedItem(itemToRemove)

      setSubmissions((prev) => prev.filter((s) => s.id !== submissionId))

      try {
        const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue/${submissionId}`), {
          method: "DELETE",
          credentials: "same-origin",
          headers: effectiveUserId ? { "x-user-id": effectiveUserId } : {},
        })

        if (!isCurrent()) return false
        if (!res.ok) {
          await fetchQueue()
          return false
        }

        const data = (await res.json()) as { ok: boolean; queueRevision: number }
        if (!isCurrent()) return false
        setQueueRevision(data.queueRevision)
        notifyBroadcast()
        return true
      } catch {
        if (!isCurrent()) return false
        await fetchQueue()
        return false
      }
    },
    [effectiveUserId, fetchQueue, notifyBroadcast, sessionId, submissions],
  )

  // Restore a removed submission (undo)
  const restoreSubmission = useCallback(
    async (submissionId: string): Promise<boolean> => {
      if (!sessionId) return false

      const removedItem = lastRemovedItem
      if (
        !removedItem ||
        removedItem.id !== submissionId ||
        removedItem.sessionId !== sessionId
      ) {
        return false
      }

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) return false
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      try {
        const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue/${submissionId}`), {
          method: "POST",
          credentials: "same-origin",
          headers: effectiveUserId ? { "x-user-id": effectiveUserId } : {},
        })

        if (!isCurrent()) return false
        if (!res.ok) return false

        const data = (await res.json()) as { ok: boolean; submission: QueuedSubmission; queueRevision: number }
        if (!isCurrent()) return false
        setSubmissions((prev) => {
          const exists = prev.some((s) => s.id === data.submission.id)
          if (exists) return prev
          return [...prev, data.submission].sort((a, b) => a.position - b.position)
        })
        setQueueRevision(data.queueRevision)
        if (lastRemovedItem?.id === submissionId) {
          setLastRemovedItem(null)
        }
        notifyBroadcast()
        return true
      } catch {
        if (!isCurrent()) return false
        return false
      }
    },
    [effectiveUserId, lastRemovedItem?.id, notifyBroadcast, sessionId],
  )

  // Reorder submissions
  const reorderSubmissions = useCallback(
    async (orderedSubmissionIds: string[]): Promise<boolean> => {
      if (!sessionId) return false

      const currentSubmissions = submissions.filter((submission) => submission.sessionId === sessionId)
      const currentIds = new Set(currentSubmissions.map((submission) => submission.id))
      if (
        currentSubmissions.length !== submissions.length ||
        orderedSubmissionIds.length !== currentSubmissions.length ||
        new Set(orderedSubmissionIds).size !== currentIds.size ||
        orderedSubmissionIds.some((id) => !currentIds.has(id))
      ) {
        return false
      }

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) return false
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      const idToSub = new Map(submissions.map((s) => [s.id, s]))
      const optimistic = orderedSubmissionIds
        .map((id, index) => {
          const sub = idToSub.get(id)
          return sub ? { ...sub, position: index } : null
        })
        .filter((s): s is QueuedSubmission => Boolean(s))

      setSubmissions(optimistic)

      try {
        const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/queue/reorder`), {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(effectiveUserId ? { "x-user-id": effectiveUserId } : {}),
          },
          body: JSON.stringify({
            expectedQueueRevision: queueRevision,
            orderedSubmissionIds,
          }),
        })

        if (!isCurrent()) return false
        if (!res.ok) {
          // If conflict (e.g. 409), reload authoritative queue
          void fetchQueue()
          return false
        }

        const data = (await res.json()) as { ok: boolean; queueRevision: number; submissions: QueuedSubmission[] }
        if (!isCurrent()) return false
        setSubmissions(data.submissions)
        setQueueRevision(data.queueRevision)
        notifyBroadcast()
        return true
      } catch {
        if (!isCurrent()) return false
        await fetchQueue()
        return false
      }
    },
    [effectiveUserId, fetchQueue, notifyBroadcast, queueRevision, sessionId, submissions],
  )

  // Steer active turn
  const steerActiveTurn = useCallback(
    async (
      input: string,
      attachments?: CanonicalAttachment[],
    ): Promise<{
      ok: boolean
      error?: string
      rejectionReason?: "TURN_ALREADY_TERMINAL" | "NO_ACTIVE_TURN"
      steer?: TurnSteer
    }> => {
      if (!sessionId || !activeTurnId) {
        return { ok: false, rejectionReason: "NO_ACTIVE_TURN", error: "No active turn to steer" }
      }

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) {
        return { ok: false, error: "Conversation changed" }
      }
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      const clientMessageId = `steer_${crypto.randomUUID()}`
      try {
        const res = await fetch(getApiUrl(`/api/agent/${sessionId}/turns/${activeTurnId}/steer`), {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            ...(effectiveUserId ? { "x-user-id": effectiveUserId } : {}),
          },
          body: JSON.stringify({
            clientMessageId,
            input,
            attachments: attachments ?? [],
          }),
        })

        if (!isCurrent()) return { ok: false, error: "Conversation changed" }

        if (res.status === 409) {
          const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string }
          return {
            ok: false,
            rejectionReason: "TURN_ALREADY_TERMINAL",
            error: data.error || "Turn already completed",
          }
        }

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string }
          return { ok: false, error: data.error || "Failed to submit steering instruction" }
        }

        const data = (await res.json()) as { steer: TurnSteer }
        if (!isCurrent()) return { ok: false, error: "Conversation changed" }
        setPendingSteers((prev) => [...prev, data.steer])
        return { ok: true, steer: data.steer }
      } catch (err) {
        if (!isCurrent()) return { ok: false, error: "Conversation changed" }
        return { ok: false, error: String(err) }
      }
    },
    [activeTurnId, effectiveUserId, sessionId],
  )

  // Mark steer applied when SSE event arrives
  const markSteerApplied = useCallback((steerId: string) => {
    setPendingSteers((prev) => prev.filter((s) => s.id !== steerId))
  }, [])

  // Clear pending steers when active turn changes
  useEffect(() => {
    setPendingSteers([])
  }, [activeTurnId])

  // Promote next item from queue (settlement promotion or user "Run next")
  const promoteNext = useCallback(
    async (submissionId?: string, force = false): Promise<boolean> => {
      if (!sessionId || !draftId || promotingRef.current || hasDocumentConflict) {
        return false
      }
      if (activeTurnId && !force) {
        return false
      }

      const requestContextKey = `${effectiveUserId ?? ""}:${sessionId}`
      if (contextRef.current.key !== requestContextKey) return false
      const context = contextRef.current
      const isCurrent = () => context === contextRef.current

      const targetSubmission = submissionId
        ? submissions.find(
            (submission) =>
              submission.id === submissionId &&
              submission.sessionId === sessionId &&
              submission.status === "pending",
          )
        : submissions.find(
            (submission) => submission.sessionId === sessionId && submission.status === "pending",
          )

      if (!targetSubmission) return false

      promotingRef.current = true
      setIsPromoting(true)
      try {
        const ok = await onStartQueuedTurn(targetSubmission.id)
        if (!isCurrent()) return false
        if (ok) {
          setSubmissions((prev) => prev.filter((s) => s.id !== targetSubmission.id))
          // Refresh queue immediately
          await fetchQueue()
          if (!isCurrent()) return false
          notifyBroadcast()
          return true
        }
        return false
      } catch (err) {
        console.error("Failed to promote queued submission:", err)
        return false
      } finally {
        if (isCurrent()) {
          promotingRef.current = false
          setIsPromoting(false)
        }
      }
    },
    [
      activeTurnId,
      draftId,
      effectiveUserId,
      fetchQueue,
      hasDocumentConflict,
      notifyBroadcast,
      onStartQueuedTurn,
      sessionId,
      submissions,
    ],
  )

  // Automatic settlement promotion when turn completes and conditions are met
  useEffect(() => {
    // Only promote if:
    // 1. Idle and no active turn
    // 2. Not paused (no previous error/cancellation or conflict)
    // 3. Not already promoting
    // 4. Submissions exist with pending status
    if (
      turnPhase === "idle" &&
      !activeTurnId &&
      !isDrainingPaused &&
      !isPromoting &&
      submissions.some((s) => s.status === "pending")
    ) {
      void promoteNext()
    }
  }, [activeTurnId, isDrainingPaused, isPromoting, promoteNext, submissions, turnPhase])

  return {
    submissions,
    queueRevision,
    isLoading,
    isPromoting,
    isDrainingPaused,
    pauseReason,
    lastFollowUpMode,
    pendingSteers,
    lastRemovedItem,
    fetchQueue,
    enqueue,
    editSubmission,
    removeSubmission,
    restoreSubmission,
    reorderSubmissions,
    steerActiveTurn,
    setLastFollowUpMode,
    promoteNext,
    resumeDraining,
    markSteerApplied,
  }
}
