import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@/editor/document/schema"
import { formatAgentCompileDiagnostics } from "@/lib/agent-compile-diagnostics"
import { computeDocumentDigest } from "@/lib/document-digest"
import { Button } from "@/components/ui/button"
import { ChatInput, type InputAttachment } from "@/components/chat-input"
import { ChatMessage, type ParsedAttachment } from "@/components/chat-message"
import { SpinnerGapIcon, CursorIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { getApiUrl } from "@/lib/api-url"
import { useAuth } from "@/lib/auth"
import { uploadWithRetry } from "@/lib/upload-service"
import { SseParser, decodeAgentEvent } from "@/lib/agent-stream"
import {
  AGENT_PROTOCOL_VERSION,
  type AgentStartRequest,
  type AgentStartQueuedRequest,
  type AgentAnswerRequest,
  type AgentCompileResultRequest,
  type AgentContinueRequest,
  type AgentTurnRecoveryPayload,
  type CanonicalAttachment,
  type DocumentSnapshotV2,
} from "@/types/agent-protocol"
import { MODEL_REGISTRY, type ReasoningEffort } from "@/types/models"
import { SignInDialog } from "@/components/sign-in-dialog"
import { useDocumentStore } from "@/editor/document/store"
import { applyAgentSnapshot } from "@/editor/document/apply-agent-snapshot"
import { migrateDocumentContent } from "@/editor/document/migration"
import { getDocumentSnapshotKey, saveDocumentSnapshot } from "@/editor/document/storage"
import { logger } from "@/lib/client-logger"
import { useAgentQueue } from "@/hooks/use-agent-queue"
import { AgentQueueTray } from "@/components/agent-queue-tray"
import { toast } from "sonner"
import {
  agentReducer,
  initialAgentState,
  type AgentChatMessage,
} from "./agent-controller"

export type PlateAgentOperation =
  | { type: "insertNodes"; nodes: unknown[]; beforeId?: string; afterId?: string }
  | { type: "replaceNode"; nodeId: string; node: unknown }
  | { type: "removeNodes"; nodeIds: string[] }
  | { type: "moveNodes"; nodeIds: string[]; beforeId?: string; afterId?: string }
  | { type: "selectTemplate"; nodes?: unknown[]; publishing?: Record<string, unknown> }
  | { type: "setTitle"; title: string }
  | { type: "setPublishing"; publishing: Record<string, unknown> }
  | { type: "setVariables"; variables: unknown[] }

export interface AgentChatProps {
  editor?: PlateEditor
  saveNow?: () => Promise<void>
  saveBarrier?: () => Promise<{ success: boolean; version: number }>
  content?: Value
  title: string
  publishing?: Record<string, unknown>
  variables?: unknown[]
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: any) => void
  onVariablesChange?: (variables: any) => void
  sessionId?: string | null
  onSessionIdChange?: (id: string | null) => void
  draftId?: string
  onStatusChange?: (status: "idle" | "thinking" | "waiting" | "compiling") => void
  onComplete?: (
    title: string,
    publishing: any,
    content?: Value,
    variables?: any[]
  ) => Promise<{ success: boolean; error?: string; diagnostics?: unknown[] }>
  onAuthRequired?: () => void
  modelPreference?: string
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
  embedded?: boolean
  active?: boolean
  // Legacy props kept as optional no-ops during transition
  documentRevision?: number
  documentCloudVersion?: number
  onContentChange?: (content: Value) => void
  onOperation?: (operation: any) => any
  onStateSnapshot?: (state: any) => any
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

function randomId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`
  }
}

let turnSequence = 0
function nextTurnId(): string {
  return `${randomId()}-${turnSequence++}`
}

/**
 * A completed turn can be visible in D1 before its staged R2 snapshot is
 * readable. Keep this retry deliberately short: the caller still surfaces a
 * recoverable error instead of claiming the edit was applied indefinitely.
 */
const COMPLETED_SNAPSHOT_RETRY_DELAYS_MS = [0, 100, 250, 500] as const

function waitForAgentRetry(delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  if (delayMs <= 0) return Promise.resolve(true)
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (ready: boolean) => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener("abort", onAbort)
      resolve(ready)
    }
    const onAbort = () => finish(false)
    timer = setTimeout(() => finish(true), delayMs)
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) finish(false)
  })
}

type StagedAgentSnapshot = DocumentSnapshotV2 & {
  cloudVersion: number
  digest?: string
}

class StagedSnapshotIntegrityError extends Error {
  constructor() {
    super("The agent returned a staged document with an invalid digest.")
    this.name = "StagedSnapshotIntegrityError"
  }
}

function snapshotDigest(snapshot: DocumentSnapshotV2): string {
  return computeDocumentDigest(snapshot as Parameters<typeof computeDocumentDigest>[0])
}

function parseStagedSnapshot(stagedSnapshot: StagedAgentSnapshot): {
  snapshot: DocumentSnapshotV2
  digest: string
} {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(stagedSnapshot)
  if (!parsed.success) throw new Error("The agent returned an invalid document snapshot.")
  const snapshot = parsed.data as DocumentSnapshotV2
  const digest = snapshotDigest(snapshot)
  if (stagedSnapshot.digest !== undefined && stagedSnapshot.digest !== digest) {
    throw new StagedSnapshotIntegrityError()
  }
  return { snapshot, digest }
}

/**
 * Applying a snapshot passes through the editor migration boundary. Digest the
 * same canonical value that Plate receives so legacy media captions and other
 * migrated nodes do not look like a failed reconciliation.
 */
function appliedSnapshotDigest(snapshot: DocumentSnapshotV2, hasEditor: boolean): string {
  return snapshotDigest({
    ...snapshot,
    content: (hasEditor ? migrateDocumentContent(snapshot.content) : snapshot.content) as DocumentSnapshotV2["content"],
  })
}

export function AgentChat({
  editor,
  saveNow,
  saveBarrier,
  content = [],
  title,
  publishing = {},
  variables = [],
  onTitleChange,
  onPublishingChange,
  onVariablesChange,
  sessionId: suppliedSessionId,
  onSessionIdChange,
  draftId = "draft",
  onStatusChange,
  onComplete,
  onAuthRequired,
  modelPreference = "auto",
  reasoningEffort = "medium",
  onReasoningEffortChange,
  open,
  onOpenChange,
  hideTrigger = false,
  embedded = false,
  active: _active = true,
  onOperation,
  onStateSnapshot,
}: AgentChatProps) {
  const { user, effectiveUserId } = useAuth()
  const [state, dispatch] = useReducer(agentReducer, initialAgentState)
  const [sessionId, setSessionId] = useState<string | null>(suppliedSessionId ?? null)
  const [authOpen, setAuthOpen] = useState(false)
  const [selectedModelPreference, setSelectedModelPreference] = useState(modelPreference)
  const [newResponse, setNewResponse] = useState(false)
  const [conflictState, setConflictState] = useState<{
    stagedSnapshot: DocumentSnapshotV2 & { cloudVersion: number }
    baseDraftDigest: string
  } | null>(null)

  const contextGenerationRef = useRef(0)
  const activeTurnAbortRef = useRef<AbortController | null>(null)
  const executingCompileTokenRef = useRef<string | null>(null)
  const [compileRetryNeeded, setCompileRetryNeeded] = useState(false)
  const ackTurnRef = useRef<{ resolve: (ok: boolean) => void } | null>(null)
  const prevSessionIdRef = useRef<string | null | undefined>(undefined)
  const sessionRef = useRef(sessionId)
  sessionRef.current = sessionId
  const draftIdRef = useRef(draftId)
  draftIdRef.current = draftId

  const serverConfirmedSessionRef = useRef<boolean>(Boolean(suppliedSessionId))
  const startQueuedTurnRef = useRef<(submissionId?: string) => Promise<boolean>>(async () => false)
  const queue = useAgentQueue({
    sessionId,
    draftId,
    effectiveUserId,
    activeTurnId: state.activeTurnId,
    turnPhase: state.phase,
    hasDocumentConflict: Boolean(conflictState),
    isExistingSession: Boolean(suppliedSessionId || serverConfirmedSessionRef.current),
    onStartQueuedTurn: (submissionId) => startQueuedTurnRef.current(submissionId),
  })
  const queueRef = useRef(queue)
  queueRef.current = queue
  const editorRef = useRef(editor)
  editorRef.current = editor
  const saveNowRef = useRef(saveNow)
  saveNowRef.current = saveNow
  const saveBarrierRef = useRef(saveBarrier)
  saveBarrierRef.current = saveBarrier
  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const turnBaseDigestRef = useRef<string>("")
  const committingTurnIdRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const lifecycleAbortRef = useRef<AbortController | null>(null)
  if (!lifecycleAbortRef.current) lifecycleAbortRef.current = new AbortController()

  useEffect(() => {
    setSelectedModelPreference(modelPreference)
  }, [modelPreference])

  const requireAuth = useCallback(() => {
    if (onAuthRequired) onAuthRequired()
    else setAuthOpen(true)
  }, [onAuthRequired])

  // Sync external coarse status
  useEffect(() => {
    const coarse =
      state.phase === "running" || state.phase === "queued" || state.phase === "committing"
        ? "thinking"
        : state.phase === "waiting_compile"
        ? "compiling"
        : state.phase === "waiting_user" || state.phase === "waiting_continue"
        ? "waiting"
        : "idle"
    onStatusChange?.(coarse)
  }, [state.phase, onStatusChange])

  // Poll recovery endpoint if connection dropped
  const pollTurnRecovery = useCallback(
    async (sid: string, tid: string): Promise<AgentTurnRecoveryPayload | null> => {
      const generation = contextGenerationRef.current
      const signal = lifecycleAbortRef.current?.signal
      if (!signal || signal.aborted) return null
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (signal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return null
        try {
          const res = await fetch(
            getApiUrl(`/api/sessions/${sid}/turns/${tid}?includeSnapshot=true`),
            {
              credentials: "same-origin",
              headers: { "x-user-id": effectiveUserId },
              signal,
            },
          )
          if (res.ok) {
            const recovery = (await res.json()) as AgentTurnRecoveryPayload
            if (signal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return null
            dispatch({ type: "APPLY_RECOVERY", payload: recovery })
            if (
              recovery.status === "completed" ||
              recovery.status === "failed" ||
              recovery.status === "cancelled" ||
              recovery.status === "waiting_user" ||
              recovery.status === "waiting_compile" ||
              recovery.status === "waiting_continue"
            ) {
              return recovery
            }
          }
        } catch {}
        if (!(await waitForAgentRetry(2000, signal))) return null
      }
      if (!signal.aborted && generation === contextGenerationRef.current && sessionRef.current === sid) {
        dispatch({ type: "REQUEST_FAILED", code: "STREAM_INTERRUPTED", message: "The connection ended before completion could be confirmed. Reload the turn to recover its latest state." })
      }
      return null
    },
    [effectiveUserId],
  )

  // Route/session id changes from parent
  useEffect(() => {
    if (suppliedSessionId === undefined) return
    if (suppliedSessionId === prevSessionIdRef.current) return
    prevSessionIdRef.current = suppliedSessionId

    const generation = ++contextGenerationRef.current
    executingCompileTokenRef.current = null
    setCompileRetryNeeded(false)
    serverConfirmedSessionRef.current = Boolean(suppliedSessionId)
    activeTurnAbortRef.current?.abort()
    activeTurnAbortRef.current = null
    committingTurnIdRef.current = null
    useDocumentStore.getState().setMutationLocked(false)
    setSessionId(suppliedSessionId ?? null)
    sessionRef.current = suppliedSessionId ?? null
    dispatch({ type: "RESET" })
    setConflictState(null)

    if (suppliedSessionId) {
      // Load session visible messages
      void fetch(getApiUrl(`/api/sessions/${suppliedSessionId}`), {
        credentials: "same-origin",
        headers: { "x-user-id": effectiveUserId },
      })
        .then(async (res) => {
          if (!res.ok) return
          const data = (await res.json()) as {
            messages?: Array<{
              id: string
              turnId: string
              role: "user" | "assistant"
              displayKind: string
              content: string | Record<string, unknown>
            }>
            activeTurnId?: string
            activeTurnStatus?: string
            status?: string
          }
          if (generation !== contextGenerationRef.current) return
          if (Array.isArray(data.messages)) {
            const mapped: AgentChatMessage[] = data.messages
              .filter((m) => {
                const text = typeof m.content === "string" ? m.content : ""
                return text !== "heartbeat" && m.id !== "heartbeat" && m.displayKind !== "heartbeat"
              })
              .map((m) => {
                const text = typeof m.content === "string" ? m.content : typeof m.content.question === "string" ? m.content.question : JSON.stringify(m.content)
                const isQuestion = m.displayKind === "question"
                return {
                  id: m.id,
                  turnId: m.turnId,
                  role: m.role,
                  kind: (m.displayKind || "text") as AgentChatMessage["kind"],
                  text,
                  question: isQuestion ? text : undefined,
                }
              })
            dispatch({ type: "SET_MESSAGES", messages: mapped })
          }
          if (data.activeTurnId) {
            void pollTurnRecovery(suppliedSessionId, data.activeTurnId)
          }
        })
        .catch(() => undefined)
    }
  }, [suppliedSessionId, effectiveUserId, pollTurnRecovery])

  // A missing SSE envelope can omit a question or terminal transition. Recover
  // from the durable turn record instead of applying later events out of order.
  useEffect(() => {
    if (!state.eventSequenceGap || !sessionId || !state.activeTurnId) return
    void pollTurnRecovery(sessionId, state.activeTurnId)
  }, [pollTurnRecovery, sessionId, state.activeTurnId, state.eventSequenceGap])

  // Clean up on unmount
  useEffect(() => {
    // React StrictMode replays effect setup/cleanup once in development. A
    // replay must get a fresh lifecycle signal; only the final cleanup should
    // cancel work for the mounted component.
    mountedRef.current = true
    if (lifecycleAbortRef.current?.signal.aborted) lifecycleAbortRef.current = new AbortController()
    return () => {
      mountedRef.current = false
      lifecycleAbortRef.current?.abort()
      contextGenerationRef.current += 1
      activeTurnAbortRef.current?.abort()
      useDocumentStore.getState().setMutationLocked(false)
    }
  }, [])

  /**
   * Let the document owner reconcile the staged value, but never use the
   * callback's return value as proof that reconciliation succeeded. Plate is
   * the source of truth for content and the document store is the source of
   * truth for metadata, so verification must read both after the callback has
   * completed.
   */
  const reconcileAndReadLiveState = useCallback(
    async (stagedSnapshot: DocumentSnapshotV2, generation: number) => {
      await onStateSnapshot?.({
        content: stagedSnapshot.content,
        title: stagedSnapshot.title,
        publishing: stagedSnapshot.publishing,
        variables: stagedSnapshot.variables,
      })
      if (generation !== contextGenerationRef.current) return null

      const latestStore = useDocumentStore.getState()
      if (onTitleChange && onTitleChange !== latestStore.setTitle) {
        onTitleChange(stagedSnapshot.title)
      }
      if (onPublishingChange && onPublishingChange !== latestStore.setPublishing) {
        onPublishingChange(stagedSnapshot.publishing)
      }
      if (onVariablesChange && onVariablesChange !== latestStore.setVariables) {
        onVariablesChange(stagedSnapshot.variables as any)
      }

      const reconciledStore = useDocumentStore.getState()
      const liveEditor = editorRef.current
      return {
        content: (liveEditor ? liveEditor.children : stagedSnapshot.content) as Value,
        title: reconciledStore.title || stagedSnapshot.title,
        publishing: reconciledStore.publishing || stagedSnapshot.publishing,
        variables: reconciledStore.variables || stagedSnapshot.variables,
      }
    },
    [onPublishingChange, onStateSnapshot, onTitleChange, onVariablesChange],
  )

  // Commit terminal staged snapshot to editor in one atomic Plate batch
  const commitTurnSnapshot = useCallback(
    async (
      sid: string,
      tid: string,
      stagedSnapshot: StagedAgentSnapshot,
      baseDraftDigest: string,
    ) => {
      if (sessionRef.current !== sid) return
      const generation = contextGenerationRef.current
      const { snapshot: normalizedSnapshot } = parseStagedSnapshot(stagedSnapshot)
      const ed = editorRef.current
      const store = useDocumentStore.getState()
      const expectedDigest = snapshotDigest(normalizedSnapshot)

      // Verify base digest for conflict detection
      const currentContent = (ed ? ed.children : content) as Value
      const currentTitle = store.title || title
      const currentPublishing = store.publishing || publishing
      const currentVariables = store.variables || variables
      const currentDigest = computeDocumentDigest({
        content: currentContent,
        title: currentTitle,
        publishing: currentPublishing,
        variables: currentVariables,
      })

      const alreadyApplied = currentDigest === expectedDigest
      if (baseDraftDigest && currentDigest !== baseDraftDigest && !alreadyApplied) {
        // Document was modified locally or by another tab while turn was running
        setConflictState({ stagedSnapshot, baseDraftDigest })
        useDocumentStore.getState().setMutationLocked(false)
        return
      }

      // Apply snapshot in one Plate history batch with metadata
      if (ed && !alreadyApplied) {
        applyAgentSnapshot(ed, stagedSnapshot as any)
      } else if (!ed && !alreadyApplied) {
        store.setTitle(stagedSnapshot.title)
        store.setPublishing(stagedSnapshot.publishing)
        store.setVariables(stagedSnapshot.variables as any)
      }

      // Give the owner a chance to reconcile a normalized editor value, then
      // verify the actual live state before any save or success callback. The
      // callback return value is intentionally ignored: it can be stale even
      // when the reconciliation itself updated Plate/store correctly.
      const liveState = await reconcileAndReadLiveState(normalizedSnapshot, generation)
      if (!liveState) return
      const appliedDigest = computeDocumentDigest(liveState)
      if (appliedDigest !== appliedSnapshotDigest(normalizedSnapshot, Boolean(editorRef.current))) {
        throw new Error("The agent result could not be verified after it was applied. Your document was not marked complete; reload the turn to retry.")
      }

      let saveOk = true
      if (saveBarrierRef.current) {
        const barrier = await saveBarrierRef.current()
        saveOk = barrier.success
      } else {
        await saveNowRef.current?.()
        const savedStore = useDocumentStore.getState()
        // saveNow has a void return and reports failures through the store.
        // Do not acknowledge a turn when that path did not reach a durable
        // saved state. In test/embedded contexts without a persistence hook,
        // there is no save barrier to validate.
        if (saveNowRef.current) {
          saveOk = savedStore.globalRevision === savedStore.savedRevision && savedStore.saveStatus === "saved"
        }
      }

      if (generation !== contextGenerationRef.current) return
      if (!saveOk) {
        useDocumentStore.getState().setMutationLocked(false)
        dispatch({ type: "REQUEST_FAILED", code: "SNAPSHOT_SAVE_FAILED", message: "Failed to save changes from AI turn. Your edits remain in the editor. Reload the turn to retry saving." })
        return
      }

      const compileResult = await onComplete?.(liveState.title, liveState.publishing, liveState.content, liveState.variables)
      if (generation !== contextGenerationRef.current) return
      if (compileResult && !compileResult.success) {
        throw new Error(compileResult.error || "The document was saved, but final compilation failed. Reload the turn to retry.")
      }

      // Acknowledge turn only after final save succeeds
      const acknowledgement = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId },
        body: JSON.stringify({ acknowledged: true }),
      })
      if (!acknowledgement.ok) throw new Error("Your edits were saved, but the turn could not be acknowledged. Reload the turn to retry.")
      const acknowledged = await acknowledgement.json().catch(() => ({}))
      if (acknowledged.acknowledged === false) throw new Error("Your edits were saved, but the turn could not be acknowledged. Reload the turn to retry.")
      if (generation !== contextGenerationRef.current) return

      useDocumentStore.getState().setMutationLocked(false)
      setConflictState(null)
      dispatch({ type: "SETTLE_TURN" })
      void queueRef.current?.promoteNext(undefined, true)
    },
    [content, effectiveUserId, onComplete, publishing, reconcileAndReadLiveState, title, variables],
  )

  // Execution engine: POST /api/agent and stream SSE
  const executeAgentRequest = useCallback(
    async (
      requestPayload:
        | AgentStartRequest
        | AgentStartQueuedRequest
        | AgentAnswerRequest
        | AgentCompileResultRequest
        | AgentContinueRequest,
    ): Promise<boolean> => {
      const sid = requestPayload.sessionId
      let currentTurnId = "turnId" in requestPayload ? requestPayload.turnId : ""

      const generation = contextGenerationRef.current
      const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
      const controller = new AbortController()
      activeTurnAbortRef.current = controller

      try {
        const response = await fetch(getApiUrl("/api/agent"), {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "x-user-id": effectiveUserId,
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        })

        if (!isCurrent() || controller.signal.aborted) return false
        if (!response.ok) {
          const errData = (await response.json().catch(() => ({}))) as {
            code?: string
            message?: string
            error?: string
          }
          const msg = friendlyError(errData.code, errData.message || errData.error, response.status)
          toast.error(msg)
          ackTurnRef.current?.resolve(false)
          ackTurnRef.current = null
          if (!isCurrent()) return false
          dispatch({ type: "REQUEST_FAILED", code: errData.code || "REQUEST_FAILED", message: msg })
          useDocumentStore.getState().setMutationLocked(false)
          if (requestPayload.type !== "start" && requestPayload.type !== "start_queued" && currentTurnId) {
            await pollTurnRecovery(sid, currentTurnId)
          }
          return false
        }

        const contentType = response.headers.get("content-type") || ""
        if (contentType.includes("application/json")) {
          ackTurnRef.current?.resolve(true)
          ackTurnRef.current = null
          activeTurnAbortRef.current = null
          if (currentTurnId) void pollTurnRecovery(sid, currentTurnId)
          return true
        }

        // Process stream
        void (async () => {
          try {
            const body = response.body
            if (!body) {
              if (currentTurnId) await pollTurnRecovery(sid, currentTurnId)
              return
            }

            const reader = body.getReader()
            const sseParser = new SseParser()
            const textDecoder = new TextDecoder()
            let receivedTerminal = false

            while (true) {
              const { done, value } = await reader.read()
              if (!isCurrent() || controller.signal.aborted) { await reader.cancel(); return }
              if (done) break

              const text = textDecoder.decode(value, { stream: true })
              const records = sseParser.feed(text)

              for (const record of records) {
                const event = decodeAgentEvent(record.data)
                if (!event || event.sessionId !== sid || (currentTurnId && event.turnId !== currentTurnId)) continue

                if (event.turnId) {
                  currentTurnId = event.turnId
                }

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

                if (
                  event.type === "turn_finished" ||
                  event.type === "turn_failed" ||
                  event.type === "turn_cancelled"
                ) {
                  receivedTerminal = true
                }
              }
            }

            // Flush remaining buffer
            if (!isCurrent() || controller.signal.aborted) return
            const finalRecords = [...sseParser.feed(textDecoder.decode()), ...sseParser.flush()]
            reader.releaseLock()
            for (const record of finalRecords) {
              const event = decodeAgentEvent(record.data)
              if (!event || event.sessionId !== sid || (currentTurnId && event.turnId !== currentTurnId)) continue
              if (event.turnId) currentTurnId = event.turnId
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
              if (
                event.type === "turn_finished" ||
                event.type === "turn_failed" ||
                event.type === "turn_cancelled"
              ) {
                receivedTerminal = true
              }
            }

            // If disconnected before terminal event, poll recovery
            if (!receivedTerminal && !controller.signal.aborted && currentTurnId) {
              await pollTurnRecovery(sid, currentTurnId)
            }
          } catch (err: unknown) {
            if (!isCurrent() || controller.signal.aborted) return
            if (currentTurnId) await pollTurnRecovery(sid, currentTurnId)
          } finally {
            if (!isCurrent() || activeTurnAbortRef.current !== controller) return
            ackTurnRef.current?.resolve(false)
            ackTurnRef.current = null
            activeTurnAbortRef.current = null
          }
        })()

        return true
      } catch (err: unknown) {
        if (!isCurrent() || controller.signal.aborted) return false
        ackTurnRef.current?.resolve(false)
        ackTurnRef.current = null
        activeTurnAbortRef.current = null
        if (currentTurnId) await pollTurnRecovery(sid, currentTurnId)
        return false
      }
    },
    [effectiveUserId, pollTurnRecovery],
  )

  // Start a new turn
  const startTurn = useCallback(
    async (text: string, inputAttachments?: InputAttachment[]) => {
      if (!user) {
        requireAuth()
        return false
      }

      const sid = sessionRef.current ?? crypto.randomUUID()
      if (!sessionRef.current) {
        setSessionId(sid)
        sessionRef.current = sid
        onSessionIdChange?.(sid)
      }

      const tid = nextTurnId()

      // 1. Lock editor mutations immediately
      useDocumentStore.getState().setMutationLocked(true)

      // 2. Saving durability barrier before turn
      let barrierVersion = useDocumentStore.getState().cloudVersion ?? 0
      if (saveBarrierRef.current) {
        const barrier = await saveBarrierRef.current()
        if (!barrier.success) {
          useDocumentStore.getState().setMutationLocked(false)
          dispatch({ type: "SETTLE_TURN" })
          return false
        }
        barrierVersion = barrier.version
      } else {
        await saveNowRef.current?.()
      }

      // 3. Capture snapshot after save succeeds
      const store = useDocumentStore.getState()
      const ed = editorRef.current
      const currentContent = (ed?.children ?? content) as Value
      const currentTitle = store.title || title
      const currentPublishing = store.publishing || publishing
      const currentVariables = store.variables || variables
      const savedDraftVersion = barrierVersion

      const baseDigest = computeDocumentDigest({
        content: currentContent,
        title: currentTitle,
        publishing: currentPublishing,
        variables: currentVariables,
      })
      turnBaseDigestRef.current = baseDigest

      const targetDraftId = getDocumentSnapshotKey(store.filePath, store.id ?? draftId)
      if (targetDraftId) {
        const trimmed = text.trim()
        const snapshotLabel = trimmed
          ? `Before AI: ${trimmed.slice(0, 50)}${trimmed.length > 50 ? "…" : ""}`
          : "Before AI edit"
        void saveDocumentSnapshot(
          targetDraftId,
          {
            content: currentContent as any,
            title: currentTitle,
            publishing: currentPublishing,
            variables: currentVariables as any,
          },
          {
            type: "manual_save",
            label: snapshotLabel,
            agentSessionId: sid,
          },
        ).then((snapId) => {
          if (snapId) {
            useDocumentStore.getState().bumpSnapshotRevision()
          }
        }).catch((err) => {
          logger.warn("[agent-chat] pre-turn snapshot failed", { error: err instanceof Error ? err.message : String(err) })
        })
      }

      const canonicalAttachments: CanonicalAttachment[] = (inputAttachments ?? []).map((att) => ({
        url: att.preview,
        contentType: att.contentType,
        filename: att.filename,
      }))

      const userMessage: AgentChatMessage = {
        id: `msg-user-${tid}`,
        turnId: tid,
        role: "user",
        kind: "text",
        text,
        attachments: (inputAttachments ?? []).map((att) => ({
          filename: att.filename,
          preview: att.preview,
          text: "",
        })),
      }

      contextGenerationRef.current += 1
      dispatch({ type: "START_TURN", turnId: tid, userMessage })

      const startRequest: AgentStartRequest = {
        protocolVersion: AGENT_PROTOCOL_VERSION,
        type: "start",
        sessionId: sid,
        turnId: tid,
        draftId: draftIdRef.current,
        modelPreference: selectedModelPreference,
        reasoningEffort,
        message: text,
        attachments: canonicalAttachments,
        savedDraftVersion,
        baseDigest,
        document: {
          title: currentTitle,
          content: currentContent as any[],
          publishing: currentPublishing as Record<string, unknown>,
          variables: currentVariables as any[],
        },
      }

      return new Promise<boolean>((resolve) => {
        ackTurnRef.current = { resolve }
        void executeAgentRequest(startRequest).then((ok) => {
          if (!ok) {
            ackTurnRef.current?.resolve(false)
            ackTurnRef.current = null
          }
        }).catch(() => {
          ackTurnRef.current?.resolve(false)
          ackTurnRef.current = null
        })
      })
    },
    [content, executeAgentRequest, onSessionIdChange, publishing, reasoningEffort, requireAuth, selectedModelPreference, title, user, variables],
  )

  // Start a turn from the queued submissions
  const startQueuedTurn = useCallback(
    async (submissionId?: string): Promise<boolean> => {
      if (!user) {
        requireAuth()
        return false
      }

      const sid = sessionRef.current
      if (!sid) return false

      const targetSubmission = submissionId
        ? queueRef.current?.submissions.find((s) => s.id === submissionId)
        : queueRef.current?.submissions.find((s) => s.status === "pending")

      // 1. Lock editor mutations immediately
      useDocumentStore.getState().setMutationLocked(true)

      // 2. Saving durability barrier before turn
      let barrierVersion = useDocumentStore.getState().cloudVersion ?? 0
      if (saveBarrierRef.current) {
        const barrier = await saveBarrierRef.current()
        if (!barrier.success) {
          useDocumentStore.getState().setMutationLocked(false)
          dispatch({ type: "SETTLE_TURN" })
          return false
        }
        barrierVersion = barrier.version
      } else {
        await saveNowRef.current?.()
      }

      // 3. Capture snapshot after save succeeds
      const store = useDocumentStore.getState()
      const ed = editorRef.current
      const currentContent = (ed?.children ?? content) as Value
      const currentTitle = store.title || title
      const currentPublishing = store.publishing || publishing
      const currentVariables = store.variables || variables
      const savedDraftVersion = barrierVersion

      const baseDigest = computeDocumentDigest({
        content: currentContent,
        title: currentTitle,
        publishing: currentPublishing,
        variables: currentVariables,
      })
      turnBaseDigestRef.current = baseDigest

      const targetDraftId = getDocumentSnapshotKey(store.filePath, store.id ?? draftId)
      if (targetDraftId) {
        const queuedText = targetSubmission?.message?.trim() ?? ""
        const snapshotLabel = queuedText
          ? `Before AI: ${queuedText.slice(0, 50)}${queuedText.length > 50 ? "…" : ""}`
          : "Before AI edit"
        void saveDocumentSnapshot(
          targetDraftId,
          {
            content: currentContent as any,
            title: currentTitle,
            publishing: currentPublishing,
            variables: currentVariables as any,
          },
          {
            type: "manual_save",
            label: snapshotLabel,
            agentSessionId: sid,
          },
        ).then((snapId) => {
          if (snapId) {
            useDocumentStore.getState().bumpSnapshotRevision()
          }
        }).catch((err) => {
          logger.warn("[agent-chat] queued pre-turn snapshot failed", { error: err instanceof Error ? err.message : String(err) })
        })
      }

      if (targetSubmission) {
        const userMessage: AgentChatMessage = {
          id: `msg-user-queued-${targetSubmission.id}`,
          turnId: "",
          role: "user",
          kind: "text",
          text: targetSubmission.message,
          attachments: (targetSubmission.attachments ?? []).map((att) => ({
            filename: att.filename || "file",
            preview: att.url,
            text: "",
          })),
        }
        contextGenerationRef.current += 1
        dispatch({ type: "START_QUEUED_TURN", userMessage })
      }

      const startQueuedRequest: AgentStartQueuedRequest = {
        protocolVersion: AGENT_PROTOCOL_VERSION,
        type: "start_queued",
        sessionId: sid,
        submissionId,
        draftId: draftIdRef.current,
        savedDraftVersion,
        baseDigest,
        document: {
          title: currentTitle,
          content: currentContent as any[],
          publishing: currentPublishing as Record<string, unknown>,
          variables: currentVariables as any[],
        },
      }

      return new Promise<boolean>((resolve) => {
        ackTurnRef.current = { resolve }
        void executeAgentRequest(startQueuedRequest).then((ok) => {
          if (!ok) {
            ackTurnRef.current?.resolve(false)
            ackTurnRef.current = null
          }
        }).catch(() => {
          ackTurnRef.current?.resolve(false)
          ackTurnRef.current = null
        })
      })
    },
    [content, executeAgentRequest, publishing, requireAuth, title, user, variables],
  )
  startQueuedTurnRef.current = startQueuedTurn

  // Handle compile requested from background worker
  useEffect(() => {
    if (state.phase !== "waiting_compile" || !state.activeCompileRequest || !state.activeTurnId || !sessionId) {
      return
    }
    if (executingCompileTokenRef.current === state.activeCompileRequest.resumeToken) return
    executingCompileTokenRef.current = state.activeCompileRequest.resumeToken
    setCompileRetryNeeded(false)

    const generation = contextGenerationRef.current
    const req = state.activeCompileRequest
    const tid = state.activeTurnId
    const sid = sessionId

    void (async () => {
      try {
        // Fetch staged snapshot from recovery endpoint
        const recoveryRes = await fetch(
          getApiUrl(`/api/sessions/${sid}/turns/${tid}?includeSnapshot=true`),
          {
            credentials: "same-origin",
            headers: { "x-user-id": effectiveUserId },
          },
        )
        if (!recoveryRes.ok) throw new Error("Failed to load staged snapshot for compilation")
        const recoveryData = (await recoveryRes.json()) as AgentTurnRecoveryPayload
        const staged = recoveryData.stagedSnapshot
        if (!staged) throw new Error("The staged document is unavailable; compilation could not be verified.")
        if (!onComplete) throw new Error("PDF compilation is unavailable in this editor.")
        const { snapshot: normalizedStaged } = parseStagedSnapshot(staged as StagedAgentSnapshot)
        const digest = snapshotDigest(normalizedStaged)
        if (req.snapshot && digest !== req.snapshot.digest) throw new Error("The staged document changed before compilation. Please retry.")
        if (generation !== contextGenerationRef.current || sessionRef.current !== sid) return
        const compResult = await onComplete(normalizedStaged.title, normalizedStaged.publishing, normalizedStaged.content as Value, normalizedStaged.variables)
        const ok = compResult.success
        const diagnostics = formatAgentCompileDiagnostics(compResult)
        if (generation !== contextGenerationRef.current || sessionRef.current !== sid) return

        dispatch({ type: "CLEAR_ACTIVE_COMPILE" })

        const compileResultRequest: AgentCompileResultRequest = {
          protocolVersion: AGENT_PROTOCOL_VERSION,
          type: "compile_result",
          sessionId: sid,
          turnId: tid,
          draftId: draftIdRef.current,
          resumeToken: req.resumeToken,
          ok,
          diagnostics,
        }

        const accepted = await executeAgentRequest(compileResultRequest)
        if (!accepted && generation === contextGenerationRef.current) setCompileRetryNeeded(true)
      } catch (error) {
        if (generation !== contextGenerationRef.current || sessionRef.current !== sid) return
        dispatch({ type: "CLEAR_ACTIVE_COMPILE" })
        // Failed to compile; report false
        const compileResultRequest: AgentCompileResultRequest = {
          protocolVersion: AGENT_PROTOCOL_VERSION,
          type: "compile_result",
          sessionId: sid,
          turnId: tid,
          draftId: draftIdRef.current,
          resumeToken: req.resumeToken,
          ok: false,
          diagnostics: [error instanceof Error ? error.message.slice(0, 10_000) : "Direct compilation request failed"],
        }
        const accepted = await executeAgentRequest(compileResultRequest)
        if (!accepted && generation === contextGenerationRef.current) setCompileRetryNeeded(true)
      }
    })()
  }, [content, effectiveUserId, executeAgentRequest, onComplete, publishing, sessionId, state.activeCompileRequest, state.activeTurnId, state.phase, title, variables])

  // Handle completed turn: commit staged snapshot
  useEffect(() => {
    if (state.phase !== "completed" || !state.activeTurnId || !sessionId) {
      if (state.phase === "completed") {
        useDocumentStore.getState().setMutationLocked(false)
      }
      return
    }
    const sid = sessionId
    const tid = state.activeTurnId

    if (committingTurnIdRef.current === tid) {
      return
    }
    committingTurnIdRef.current = tid
    const generation = contextGenerationRef.current
    const lifecycleSignal = lifecycleAbortRef.current?.signal
    if (!lifecycleSignal || lifecycleSignal.aborted) return
    // Keep the terminal message in the transcript only after the staged
    // snapshot has been loaded, applied, saved, and acknowledged. While this
    // effect is running the UI reports an applying state instead.
    dispatch({ type: "BEGIN_COMMIT" })

    void (async () => {
      try {
        let snapshotToCommit: StagedAgentSnapshot | null = null
        let baseDigestToVerify = turnBaseDigestRef.current

        if (state.terminalDocument && Array.isArray(state.terminalDocument.content)) {
          parseStagedSnapshot(state.terminalDocument as StagedAgentSnapshot)
          snapshotToCommit = state.terminalDocument as any
        } else {
          let lastRecovery: AgentTurnRecoveryPayload | null = null
          let lastRecoveryError: Error | null = null
          for (let attempt = 0; attempt < COMPLETED_SNAPSHOT_RETRY_DELAYS_MS.length; attempt += 1) {
            if (lifecycleSignal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return
            if (attempt > 0) {
              if (!(await waitForAgentRetry(COMPLETED_SNAPSHOT_RETRY_DELAYS_MS[attempt], lifecycleSignal))) return
            }
            try {
              const res = await fetch(
                getApiUrl(`/api/sessions/${sid}/turns/${tid}?includeSnapshot=true`),
                {
                  credentials: "same-origin",
                  headers: { "x-user-id": effectiveUserId },
                  signal: lifecycleSignal,
                },
              )
              if (!res.ok) {
                lastRecoveryError = new Error(`Snapshot recovery failed (${res.status}).`)
                continue
              }
              const recovery = (await res.json()) as AgentTurnRecoveryPayload
              lastRecovery = recovery
              if (recovery.stagedSnapshot && Array.isArray(recovery.stagedSnapshot.content)) {
                // Validate the advertised digest before accepting this read as
                // usable. A tampered payload must fail closed instead of being
                // retried and potentially committed later.
                parseStagedSnapshot(recovery.stagedSnapshot as StagedAgentSnapshot)
                snapshotToCommit = recovery.stagedSnapshot as StagedAgentSnapshot
                if (recovery.snapshotMetadata?.baseDraftDigest) {
                  baseDigestToVerify = recovery.snapshotMetadata.baseDraftDigest
                }
                break
              }
              lastRecoveryError = new Error("The completed turn has no staged document yet.")
            } catch (error) {
              if (lifecycleSignal.aborted) return
              if (error instanceof StagedSnapshotIntegrityError) throw error
              lastRecoveryError = error instanceof Error ? error : new Error(String(error))
            }
          }
          if (!snapshotToCommit && lastRecoveryError) {
            logger.warn("[agent-chat] completed snapshot recovery exhausted", {
              sessionId: sid,
              turnId: tid,
              status: lastRecovery?.status,
              error: lastRecoveryError.message,
            })
          }
        }

        if (lifecycleSignal.aborted || generation !== contextGenerationRef.current) return
        if (snapshotToCommit) {
          await commitTurnSnapshot(
            sid,
            tid,
            snapshotToCommit,
            baseDigestToVerify,
          )
        } else {
          throw new Error("The completed document could not be loaded. Reopen this conversation to retry retrieving your edits.")
        }
      } catch (error) {
        if (lifecycleSignal.aborted || generation !== contextGenerationRef.current) return
        useDocumentStore.getState().setMutationLocked(false)
        committingTurnIdRef.current = null
        dispatch({ type: "REQUEST_FAILED", code: "SNAPSHOT_COMMIT_FAILED", message: error instanceof Error ? error.message : "Could not apply the agent's edits. Reopen this conversation to retry." })
      }
    })()
  }, [commitTurnSnapshot, effectiveUserId, sessionId, state.activeTurnId, state.phase, state.terminalDocument])

  // Reactive terminal unlock: guarantee editor is never left locked when turn finishes/fails/cancels
  useEffect(() => {
    const isTerminal =
      state.phase === "idle" ||
      state.phase === "failed" ||
      state.phase === "cancelled"
    if (isTerminal) {
      committingTurnIdRef.current = null
      useDocumentStore.getState().setMutationLocked(false)
    }
  }, [state.phase])

  // Handle answering question
  const answerQuestion = useCallback(
    (answer: string) => {
      const q = state.activeQuestion
      const sid = sessionId
      const tid = state.activeTurnId
      if (!q || !sid || !tid) return

      dispatch({ type: "CLEAR_ACTIVE_QUESTION" })
      useDocumentStore.getState().setMutationLocked(true)

      const answerRequest: AgentAnswerRequest = {
        protocolVersion: AGENT_PROTOCOL_VERSION,
        type: "answer",
        sessionId: sid,
        turnId: tid,
        draftId: draftIdRef.current,
        resumeToken: q.resumeToken,
        questionId: q.questionId,
        answer,
      }

      void executeAgentRequest(answerRequest)
    },
    [executeAgentRequest, sessionId, state.activeQuestion, state.activeTurnId],
  )

  const handleInsertAttachment = useCallback((attachment: ParsedAttachment) => {
    if (!attachment.preview) return
    const node = {
      id: crypto.randomUUID(),
      type: "img",
      url: attachment.preview,
      ...(attachment.filename ? { caption: [{ text: attachment.filename }] } : {}),
      children: [{ text: "" }],
    }
    const ed = editorRef.current
    if (ed) {
      ed.tf.insertNodes(node, { select: true })
      toast.success(`Inserted "${attachment.filename || "image"}" into document`)
    } else {
      onOperation?.({ type: "insertNodes", nodes: [node] })
      toast.success(`Inserted "${attachment.filename || "image"}" into document`)
    }
  }, [onOperation])

  // Handle continue turn
  const continueTurn = useCallback(() => {
    const c = state.activeContinuation
    const sid = sessionId
    const tid = state.activeTurnId
    if (!c || !sid || !tid) return

    dispatch({ type: "CLEAR_ACTIVE_CONTINUATION" })
    useDocumentStore.getState().setMutationLocked(true)

    const continueRequest: AgentContinueRequest = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "continue",
      sessionId: sid,
      turnId: tid,
      draftId: draftIdRef.current,
      resumeToken: c.resumeToken,
    }

    void executeAgentRequest(continueRequest)
  }, [executeAgentRequest, sessionId, state.activeContinuation, state.activeTurnId])

  // Handle cancel turn
  const cancelTurn = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    if (!tid) return

    contextGenerationRef.current += 1
    executingCompileTokenRef.current = null
    setCompileRetryNeeded(false)
    activeTurnAbortRef.current?.abort()
    activeTurnAbortRef.current = null

    if (!sid) return

    try {
      const response = await fetch(getApiUrl(`/api/agent/${sid}/turns/${tid}/cancel`), {
          method: "POST",
          credentials: "same-origin",
          headers: { "x-user-id": effectiveUserId },
      })
      if (!response.ok) {
        await pollTurnRecovery(sid, tid)
        return
      }
      // The endpoint may only have recorded cancel_requested for a running
      // worker. Keep the editor locked and the successor queued until recovery
      // observes the authoritative terminal state.
      await pollTurnRecovery(sid, tid)
    } catch {
      await pollTurnRecovery(sid, tid)
    }
  }, [effectiveUserId, pollTurnRecovery, sessionId, state.activeTurnId])

  // Conflict resolution handlers
  const handleApplyConflict = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    const generation = contextGenerationRef.current
    const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
    if (!conflictState || !sid || !tid || !editorRef.current || !isCurrent()) return
    const { stagedSnapshot } = conflictState
    let normalizedSnapshot: DocumentSnapshotV2
    let liveState: Awaited<ReturnType<typeof reconcileAndReadLiveState>>
    try {
      normalizedSnapshot = parseStagedSnapshot(stagedSnapshot).snapshot
      applyAgentSnapshot(editorRef.current, normalizedSnapshot as any)
      liveState = await reconcileAndReadLiveState(normalizedSnapshot, generation)
    } catch (error) {
      if (!isCurrent()) return
      useDocumentStore.getState().setMutationLocked(false)
      dispatch({ type: "REQUEST_FAILED", code: "SNAPSHOT_VERIFY_FAILED", message: error instanceof Error ? error.message : "The AI result could not be verified after applying it. Reload the turn to retry." })
      return
    }
    if (!liveState) return
    const appliedDigest = computeDocumentDigest(liveState)
    if (appliedDigest !== appliedSnapshotDigest(normalizedSnapshot, true)) {
      useDocumentStore.getState().setMutationLocked(false)
      dispatch({ type: "REQUEST_FAILED", code: "SNAPSHOT_VERIFY_FAILED", message: "The AI result could not be verified after applying it. Reload the turn to retry." })
      return
    }
    let saveSucceeded = false
    if (saveBarrierRef.current) {
      saveSucceeded = (await saveBarrierRef.current()).success
    } else {
      await saveNowRef.current?.()
      const store = useDocumentStore.getState()
      saveSucceeded = store.globalRevision === store.savedRevision && store.saveStatus === "saved"
    }
    if (!isCurrent()) return
    if (!saveSucceeded) return
    try {
      const acknowledgement = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId },
        body: JSON.stringify({ acknowledged: true }),
      })
      if (!isCurrent()) return
      if (!acknowledgement.ok) throw new Error("Your edits were saved, but the turn could not be acknowledged.")
      const acknowledged = await acknowledgement.json().catch(() => ({}))
      if (!isCurrent()) return
      if (acknowledged.acknowledged === false) throw new Error("Your edits were saved, but the turn could not be acknowledged.")
    } catch (error) {
      if (!isCurrent()) return
      dispatch({ type: "REQUEST_FAILED", code: "ACKNOWLEDGEMENT_FAILED", message: error instanceof Error ? error.message : "Your edits were saved, but the turn could not be acknowledged." })
      return
    }
    if (!isCurrent()) return
    setConflictState(null)
    dispatch({ type: "SETTLE_TURN" })
    void queueRef.current?.promoteNext(undefined, true)
  }, [conflictState, effectiveUserId, reconcileAndReadLiveState, sessionId, state.activeTurnId])

  const handleDiscardConflict = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    const generation = contextGenerationRef.current
    const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
    if (!conflictState || !sid || !tid || !isCurrent()) return
    try {
      const acknowledgement = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId },
        body: JSON.stringify({ acknowledged: true }),
      })
      if (!isCurrent()) return
      if (!acknowledgement.ok) throw new Error("The turn could not be acknowledged. Please retry before starting another turn.")
      const acknowledged = await acknowledgement.json().catch(() => ({}))
      if (!isCurrent()) return
      if (acknowledged.acknowledged === false) throw new Error("The turn could not be acknowledged. Please retry before starting another turn.")
    } catch (error) {
      if (!isCurrent()) return
      dispatch({ type: "REQUEST_FAILED", code: "ACKNOWLEDGEMENT_FAILED", message: error instanceof Error ? error.message : "The turn could not be acknowledged. Please retry before starting another turn." })
      return
    }
    if (!isCurrent()) return
    setConflictState(null)
    dispatch({ type: "SETTLE_TURN" })
    void queueRef.current?.promoteNext(undefined, true)
  }, [conflictState, effectiveUserId, sessionId, state.activeTurnId])

  // Auto scroll
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    if (isNearBottomRef.current) setNewResponse(false)
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (isNearBottomRef.current) el.scrollTop = el.scrollHeight
    else if (state.phase === "running") setNewResponse(true)
  }, [state.messages, state.phase])

  const selectedModelId = selectedModelPreference === "gpt-5.4-mini" ? "gpt-5.4-mini" : "gpt-5.6-luna"
  const hasMessages = state.messages.length > 0
  const isTurnActive =
    state.phase === "queued" ||
    state.phase === "running" ||
    state.phase === "committing" ||
    state.phase === "waiting_user" ||
    state.phase === "waiting_compile" ||
    state.phase === "waiting_continue"

  const feedback = (
    <div className="mx-auto w-full max-w-3xl space-y-2 px-4" aria-live="polite">
      {isTurnActive && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <SpinnerGapIcon className="size-3 animate-spin text-primary" />
          {state.currentActivity?.message || state.currentStatusMessage || "Working on the document…"}
        </div>
      )}
      {state.phase === "waiting_continue" && state.activeContinuation && (
        <div className="flex items-center gap-2 rounded-md border border-border/80 bg-muted/40 p-2">
          <span className="text-xs text-muted-foreground">The agent can continue refining this document.</span>
          <Button variant="default" size="xs" onClick={continueTurn}>
            Continue
          </Button>
        </div>
      )}
      {conflictState && (
        <div className="flex flex-col gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <WarningCircleIcon className="size-4 text-amber-600 dark:text-amber-400" />
            The document changed while the AI was working.
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Button variant="default" size="xs" onClick={handleApplyConflict}>
              Apply AI result anyway
            </Button>
            <Button variant="outline" size="xs" onClick={handleDiscardConflict}>
              Discard AI result
            </Button>
          </div>
        </div>
      )}
      {(compileRetryNeeded || state.error) && state.activeTurnId && sessionId && (
        <Button variant="outline" size="xs" onClick={() => {
          executingCompileTokenRef.current = null
          setCompileRetryNeeded(false)
          committingTurnIdRef.current = null
          void pollTurnRecovery(sessionId, state.activeTurnId!)
        }}>
          {compileRetryNeeded ? "Retry PDF verification" : "Reload turn"}
        </Button>
      )}
      {state.error && (
        <p role="alert" className="text-xs text-destructive">
          {friendlyError(state.error.code, state.error.message)}
        </p>
      )}
    </div>
  )

  const panel = (
    <div className={hasMessages ? "flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col justify-center"}>
      {hasMessages && (
        <div ref={scrollRef} onScroll={handleScroll} className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl space-y-3 p-4">
            {state.messages.map((message) => (
              <ChatMessage
                key={message.id}
                role={message.role}
                content={message.text}
                attachments={message.attachments}
                onInsertAttachment={handleInsertAttachment}
                kind={message.kind === "text" || message.kind === "activity" ? "normal" : message.kind}
                question={message.question}
                questionId={message.questionId}
                options={message.options}
                onAnswer={answerQuestion}
              />
            ))}
            {feedback}
          </div>
          {newResponse && (
            <Button
              variant="outline"
              size="sm"
              className="sticky bottom-2 left-1/2 -translate-x-1/2"
              onClick={() => {
                isNearBottomRef.current = true
                setNewResponse(false)
                if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight
              }}
            >
              New response
            </Button>
          )}
        </div>
      )}
      {!hasMessages && feedback}

      <div className="mx-auto w-full max-w-3xl">
        <AgentQueueTray
          submissions={queue.submissions}
          pendingSteers={queue.pendingSteers}
          activeTurnId={state.activeTurnId}
          isBusy={isTurnActive}
          isDrainingPaused={queue.isDrainingPaused}
          pauseReason={queue.pauseReason}
          lastRemovedItem={queue.lastRemovedItem}
          onEdit={async (id, updates) => queue.editSubmission(id, updates)}
          onRemove={async (id) => queue.removeSubmission(id)}
          onRestore={async (id) => queue.restoreSubmission(id)}
          onReorder={async (ids) => queue.reorderSubmissions(ids)}
          onSteerNow={async (sub) => {
            const res = await queue.steerActiveTurn(sub.message, sub.attachments)
            if (res.ok) {
              await queue.removeSubmission(sub.id)
              toast.success("Steering instruction sent")
            } else if (res.rejectionReason === "TURN_ALREADY_TERMINAL") {
              toast.error("Turn already finished. Message remains in queue.")
            } else {
              toast.error(res.error || "Failed to send steering instruction")
            }
          }}
          onRunNext={async (id) => queue.promoteNext(id)}
          onResumeDraining={() => {
            queue.resumeDraining()
            void queue.promoteNext()
          }}
        />
        <ChatInput
          onSend={startTurn}
          onQueue={async (text, inputAttachments) => {
            const canonicalAtts = (inputAttachments ?? []).map((att) => ({
              url: att.preview,
              contentType: att.contentType,
              filename: att.filename,
            }))
            const res = await queue.enqueue(text, canonicalAtts, selectedModelPreference, reasoningEffort)
            return res.ok
          }}
          onSteer={async (text, inputAttachments) => {
            const canonicalAtts = (inputAttachments ?? []).map((att) => ({
              url: att.preview,
              contentType: att.contentType,
              filename: att.filename,
            }))
            const res = await queue.steerActiveTurn(text, canonicalAtts)
            if (!res.ok && res.rejectionReason === "TURN_ALREADY_TERMINAL") {
              toast.info("Turn already finished. Queueing message instead.")
              const qRes = await queue.enqueue(text, canonicalAtts, selectedModelPreference, reasoningEffort)
              return qRes.ok
            }
            if (res.ok) {
              toast.success("Steering instruction sent")
            }
            return res.ok
          }}
          followUpMode={queue.lastFollowUpMode}
          onFollowUpModeChange={queue.setLastFollowUpMode}
          onAbort={isTurnActive ? cancelTurn : undefined}
          requiresAuth={!user}
          onAuthRequired={requireAuth}
          blockSend={isTurnActive && state.phase !== "waiting_user"}
          modelName={user?.plan === "premium" ? MODEL_REGISTRY[selectedModelId].name : "GPT-5.4 Mini"}
          modelPreference={selectedModelPreference}
          onModelPreferenceChange={setSelectedModelPreference}
          reasoningEffort={reasoningEffort}
          onReasoningEffortChange={onReasoningEffortChange}
          onUploadAttachment={(file, attachmentId, onProgress) =>
            uploadWithRetry(attachmentId, file, {
              type: file.type === "application/pdf" ? "chat-attachment" : "chat-image",
              compress: true,
              onProgress,
            }).then((res) => ({
              url: res.url,
              contentType: res.contentType,
            }))
          }
          placeholder="Ask for document edits…"
          userPlan={user?.plan ?? "anonymous"}
        />
      </div>

      <SignInDialog
        open={authOpen}
        onOpenChange={setAuthOpen}
        title="Sign in to use the AI agent"
        description="Sign in to chat with the document agent and keep your work synced."
      />
    </div>
  )

  if (embedded) return panel

  return (
    <>
      {!hideTrigger && (
        <Button variant="outline" size="icon-sm" onClick={() => onOpenChange?.(!open)} aria-label="Open AI agent">
          <CursorIcon className="size-4" />
        </Button>
      )}
      {open && panel}
    </>
  )
}
