import { useCallback, useMemo, useRef } from "react"
import type { MutableRefObject, RefObject } from "react"
import type { AgentTurnRecoveryPayload } from "@/contracts/agent/protocol"
import { toast } from "sonner"
import { useDocumentStore } from "@/editor/document/store"
import {
  consumeAgentStream,
  fetchTurnRecovery,
  postAgentRequest,
  readTurnRecovery,
  type AgentRequestPayload,
} from "./agent-client"
import type { AgentRuntimeDispatch, AgentRuntimeQueuePort } from "./runtime-types"
import { waitForAgentRetry } from "./snapshots"

interface AgentRequestOptions {
  effectiveUserId: string
  dispatch: AgentRuntimeDispatch
  sessionRef: MutableRefObject<string | null>
  contextGenerationRef: MutableRefObject<number>
  mountedRef: RefObject<boolean>
  lifecycleAbortRef: MutableRefObject<AbortController | null>
  queueRef: MutableRefObject<AgentRuntimeQueuePort | null>
}

export interface AgentRequestRuntime {
  activeTurnAbortRef: MutableRefObject<AbortController | null>
  serverConfirmedSessionRef: MutableRefObject<boolean>
  ackTurnRef: MutableRefObject<{ resolve: (ok: boolean) => void } | null>
  pollTurnRecovery: (sessionId: string, turnId: string) => Promise<AgentTurnRecoveryPayload | null>
  executeAgentRequest: (payload: AgentRequestPayload) => Promise<boolean>
}

function friendlyError(code: string | undefined, message: string | undefined, status?: number): string {
  if (code === "ACCOUNT_REQUIRED" || status === 401) return "Sign in to use the AI agent."
  if (code === "SESSION_BUSY" || status === 409) return "This chat is still finishing another turn. You can queue one message below."
  if (code === "BUDGET_EXHAUSTED" || status === 402) return message || "Your AI usage limit has been reached. Please try again later."
  if (code === "DOCUMENT_CONFLICT" || code === "STALE_DOCUMENT") return "The document changed while the agent was working. Review the result before trying again."
  if (code === "TURN_STATE_UNAVAILABLE") return "The agent connection was interrupted. Your message is preserved; retry when ready."
  if (code === "MODEL_TIMEOUT") return "The AI provider timed out. Your message is preserved; retry when ready."
  if (code === "MODEL_UNAVAILABLE") return "The AI provider is temporarily unavailable. Your message is preserved; retry when ready."
  return message || (status ? `The agent request failed (${status}).` : "The agent request failed. Your message is preserved; retry when ready.")
}

const RECOVERY_POLL_DELAY_MS = 2_000

export function useAgentRequests({
  effectiveUserId,
  dispatch,
  sessionRef,
  contextGenerationRef,
  mountedRef,
  lifecycleAbortRef,
  queueRef,
}: AgentRequestOptions): AgentRequestRuntime {
  const activeTurnAbortRef = useRef<AbortController | null>(null)
  const serverConfirmedSessionRef = useRef(false)
  const ackTurnRef = useRef<{ resolve: (ok: boolean) => void } | null>(null)

  const pollTurnRecovery = useCallback(async (sid: string, tid: string): Promise<AgentTurnRecoveryPayload | null> => {
    const generation = contextGenerationRef.current
    const signal = lifecycleAbortRef.current?.signal
    if (!signal || signal.aborted) return null

    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (signal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return null
      try {
        const response = await fetchTurnRecovery(sid, tid, effectiveUserId, signal)
        if (response.ok) {
          const recovery = await readTurnRecovery(response)
          if (signal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return null
          dispatch({ type: "APPLY_RECOVERY", payload: recovery })
          if (["completed", "failed", "cancelled", "waiting_user", "waiting_compile", "waiting_continue"].includes(recovery.status)) return recovery
        }
      } catch {
        // A transient recovery failure is retried while the turn remains active.
      }
      if (!(await waitForAgentRetry(RECOVERY_POLL_DELAY_MS, signal))) return null
    }

    if (!signal.aborted && generation === contextGenerationRef.current && sessionRef.current === sid) {
      dispatch({ type: "REQUEST_FAILED", code: "STREAM_INTERRUPTED", message: "The connection ended before completion could be confirmed. Reload the turn to recover its latest state." })
    }
    return null
  }, [contextGenerationRef, dispatch, effectiveUserId, lifecycleAbortRef, mountedRef, sessionRef])

  const executeAgentRequest = useCallback(async (payload: AgentRequestPayload): Promise<boolean> => {
    const sid = payload.sessionId
    let currentTurnId = "turnId" in payload ? payload.turnId : ""
    const generation = contextGenerationRef.current
    const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
    const controller = new AbortController()
    activeTurnAbortRef.current = controller

    try {
      const response = await postAgentRequest(payload, effectiveUserId, controller.signal)
      if (!isCurrent() || controller.signal.aborted) return false
      if (!response.ok) {
        const error = (await response.json().catch(() => ({}))) as { code?: string; message?: string; error?: string }
        const message = friendlyError(error.code, error.message || error.error, response.status)
        toast.error(message)
        ackTurnRef.current?.resolve(false)
        ackTurnRef.current = null
        dispatch({ type: "REQUEST_FAILED", code: error.code || "REQUEST_FAILED", message })
        useDocumentStore.getState().setMutationLocked(false)
        if (payload.type !== "start" && payload.type !== "start_queued" && currentTurnId) await pollTurnRecovery(sid, currentTurnId)
        return false
      }

      if ((response.headers.get("content-type") || "").includes("application/json")) {
        ackTurnRef.current?.resolve(true)
        ackTurnRef.current = null
        activeTurnAbortRef.current = null
        if (currentTurnId) void pollTurnRecovery(sid, currentTurnId)
        return true
      }

      void (async () => {
        try {
          const result = await consumeAgentStream(response, {
            sessionId: sid,
            turnId: currentTurnId,
            signal: controller.signal,
            isCurrent,
            onEvent: (event) => {
              currentTurnId = event.turnId
              if (event.type === "turn_started") {
                serverConfirmedSessionRef.current = true
                ackTurnRef.current?.resolve(true)
                ackTurnRef.current = null
              } else if (event.type === "turn_failed") {
                ackTurnRef.current?.resolve(false)
                ackTurnRef.current = null
              } else if (event.type === "steer_applied") {
                queueRef.current?.markSteerApplied(event.steerId)
              }
              dispatch({ type: "APPLY_SSE_EVENT", event })
            },
          })
          currentTurnId = result.turnId
          if (!result.receivedTerminal && !controller.signal.aborted && isCurrent() && currentTurnId) await pollTurnRecovery(sid, currentTurnId)
        } catch {
          if (isCurrent() && !controller.signal.aborted && currentTurnId) await pollTurnRecovery(sid, currentTurnId)
        } finally {
          if (!isCurrent() || activeTurnAbortRef.current !== controller) return
          ackTurnRef.current?.resolve(false)
          ackTurnRef.current = null
          activeTurnAbortRef.current = null
        }
      })()
      return true
    } catch {
      if (!isCurrent() || controller.signal.aborted) return false
      ackTurnRef.current?.resolve(false)
      ackTurnRef.current = null
      activeTurnAbortRef.current = null
      if (currentTurnId) await pollTurnRecovery(sid, currentTurnId)
      return false
    }
  }, [contextGenerationRef, dispatch, effectiveUserId, pollTurnRecovery, queueRef, sessionRef])

  return useMemo(() => ({ activeTurnAbortRef, serverConfirmedSessionRef, ackTurnRef, pollTurnRecovery, executeAgentRequest }), [executeAgentRequest, pollTurnRecovery])
}
