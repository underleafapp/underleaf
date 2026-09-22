import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { MutableRefObject } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA, type PublishingSettings, type VariableDefinition } from "@/contracts/document/schema"
import {
  AGENT_PROTOCOL_VERSION,
  type AgentStartQueuedRequest,
  type AgentStartRequest,
  type CanonicalAttachment,
} from "@/contracts/agent/protocol"
import { getApiCredentials, getApiUrl } from "@/lib/api-url"
import { normalizeAgentActivityMessage } from "@/lib/agent-activity"
import { computeDocumentDigest } from "@/lib/document-digest"
import { getDocumentSnapshotKey, saveDocumentSnapshot } from "@/editor/document/storage"
import { useDocumentStore } from "@/editor/document/store"
import { logger } from "@/lib/client-logger"
import { toast } from "sonner"
import {
  agentReducer,
  initialAgentState,
  type AgentControllerState,
  type AgentChatMessage,
} from "@/components/agent-controller"
import type { ParsedAttachment } from "@/components/chat-message"
import type { InputAttachment } from "@/components/chat-input"
import {
  scopeAgentMessage,
  type AgentRuntimeOptions,
  type AgentRuntimeResult,
  type AgentRuntimeQueuePort,
} from "./runtime-types"
import { useAgentCommit } from "./use-agent-commit"
import { readSessionPayload } from "./agent-client"
import { useAgentRequests } from "./use-agent-requests"
import { toAgentDocumentSnapshot } from "./agent-document"

let turnSequence = 0

function nextTurnId(): string {
  try {
    return `${crypto.randomUUID()}-${turnSequence++}`
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}-${turnSequence++}`
  }
}

function currentDocument(
  editor: PlateEditor | undefined,
  content: Value,
  title: string,
  publishing: PublishingSettings,
  variables: VariableDefinition[],
): {
  content: Value
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
} {
  const store = useDocumentStore.getState()
  const document = {
    content: (editor?.children ?? content) as Value,
    title: store.title || title,
    publishing: store.publishing || publishing,
    variables: store.variables || variables,
  }
  DOCUMENT_SNAPSHOT_DATA_SCHEMA.parse(document)
  return document
}

function canonicalAttachments(attachments: InputAttachment[] | undefined): CanonicalAttachment[] {
  return (attachments ?? []).map((attachment) => ({
    url: attachment.preview,
    contentType: attachment.contentType,
    filename: attachment.filename,
  }))
}

function savePreTurnSnapshot(document: ReturnType<typeof currentDocument>, draftId: string, message: string, sessionId: string): void {
  const targetDraftId = getDocumentSnapshotKey(useDocumentStore.getState().filePath, useDocumentStore.getState().id ?? draftId)
  if (!targetDraftId) return
  const persistedDocument = DOCUMENT_SNAPSHOT_DATA_SCHEMA.parse(document)
  void saveDocumentSnapshot(targetDraftId, persistedDocument, {
    type: "manual_save",
    label: `Before AI: ${message.trim().slice(0, 50) || "edit"}`,
    agentSessionId: sessionId,
  }).then((snapshotId) => {
    if (snapshotId) useDocumentStore.getState().bumpSnapshotRevision()
  }).catch((error) => logger.warn("[agent-runtime] pre-turn snapshot failed", { error: error instanceof Error ? error.message : String(error) }))
}

function snapshotUserMessage(id: string, turnId: string, text: string, attachments: InputAttachment[] | undefined): AgentChatMessage {
  return {
    id,
    turnId,
    role: "user",
    kind: "text",
    text,
    attachments: (attachments ?? []).map((attachment) => ({ filename: attachment.filename, preview: attachment.preview, text: "" })),
  }
}

export function useAgentRuntime(options: AgentRuntimeOptions): AgentRuntimeResult & {
  state: AgentControllerState
  queueRef: MutableRefObject<AgentRuntimeQueuePort | null>
} {
  const {
    editor,
    content,
    title,
    publishing,
    variables,
    saveNow,
    saveBarrier,
    suppliedSessionId,
    onSessionIdChange,
    draftId,
    onStatusChange,
    onComplete,
    onAuthRequired,
    modelPreference,
    reasoningEffort,
    user,
    effectiveUserId,
    onTitleChange,
    onPublishingChange,
    onVariablesChange,
    scopeBlockIds,
    onStateSnapshot,
    onOperation,
    queueRef,
  } = options
  const [state, dispatch] = useReducer(agentReducer, initialAgentState)
  const [sessionId, setSessionId] = useState<string | null>(suppliedSessionId ?? null)
  const [authOpen, setAuthOpen] = useState(false)
  const [selectedModelPreference, setSelectedModelPreference] = useState(modelPreference)
  const contextGenerationRef = useRef(0)
  const sessionRef = useRef(sessionId)
  const draftIdRef = useRef(draftId)
  const editorRef = useRef(editor)
  const saveNowRef = useRef(saveNow)
  const saveBarrierRef = useRef(saveBarrier)
  const scopeBlockIdsRef = useRef<string[]>(scopeBlockIds ?? [])
  const turnBaseDigestRef = useRef("")
  const mountedRef = useRef(true)
  const lifecycleAbortRef = useRef<AbortController | null>(null)
  const previousSuppliedSessionRef = useRef<string | null | undefined>(undefined)
  if (!lifecycleAbortRef.current) lifecycleAbortRef.current = new AbortController()
  sessionRef.current = sessionId
  draftIdRef.current = draftId
  editorRef.current = editor
  saveNowRef.current = saveNow
  saveBarrierRef.current = saveBarrier
  scopeBlockIdsRef.current = scopeBlockIds ?? []

  const requests = useAgentRequests({
    effectiveUserId,
    dispatch,
    sessionRef,
    contextGenerationRef,
    mountedRef,
    lifecycleAbortRef,
    queueRef,
  })
  const commit = useAgentCommit({
    state,
    dispatch,
    sessionId,
    effectiveUserId,
    draftIdRef,
    sessionRef,
    contextGenerationRef,
    mountedRef,
    lifecycleAbortRef,
    editorRef,
    saveNowRef,
    saveBarrierRef,
    turnBaseDigestRef,
    content,
    title,
    publishing,
    variables,
    onTitleChange,
    onPublishingChange,
    onVariablesChange,
    onStateSnapshot,
    onComplete,
    queueRef,
    requests,
  })

  const requireAuth = useCallback(() => {
    if (onAuthRequired) onAuthRequired()
    else setAuthOpen(true)
  }, [onAuthRequired])

  useEffect(() => setSelectedModelPreference(modelPreference), [modelPreference])
  useEffect(() => {
    const coarse = state.phase === "running" || state.phase === "queued" || state.phase === "committing"
      ? "thinking"
      : state.phase === "waiting_compile"
      ? "compiling"
      : state.phase === "waiting_user" || state.phase === "waiting_continue"
      ? "waiting"
      : "idle"
    onStatusChange?.(coarse)
  }, [onStatusChange, state.phase])

  useEffect(() => {
    if (suppliedSessionId === undefined) return
    if (suppliedSessionId === previousSuppliedSessionRef.current) return
    previousSuppliedSessionRef.current = suppliedSessionId
    const generation = ++contextGenerationRef.current
    requests.serverConfirmedSessionRef.current = Boolean(suppliedSessionId)
    requests.activeTurnAbortRef.current?.abort()
    requests.activeTurnAbortRef.current = null
    useDocumentStore.getState().setMutationLocked(false)
    setSessionId(suppliedSessionId ?? null)
    sessionRef.current = suppliedSessionId ?? null
    dispatch({ type: "RESET" })
    if (!suppliedSessionId) return

    void fetch(getApiUrl(`/api/sessions/${suppliedSessionId}`), { credentials: getApiCredentials(), headers: { "x-user-id": effectiveUserId } })
      .then(async (response) => {
        if (!response.ok) return
        const data = await readSessionPayload(response)
        if (generation !== contextGenerationRef.current) return
        if (data.messages.length > 0) {
          const messages: AgentChatMessage[] = data.messages
            .filter((message) => message.content !== "heartbeat" && message.id !== "heartbeat")
            .map((message) => {
              const isQuestion = message.displayKind === "question"
              const text = message.displayKind === "activity"
                ? normalizeAgentActivityMessage(message.content)
                : message.content
              return { id: message.id, turnId: message.turnId, role: message.role, kind: message.displayKind, text, question: isQuestion ? message.content : undefined }
            })
          dispatch({ type: "SET_MESSAGES", messages })
        }
        if (data.activeTurnId) void requests.pollTurnRecovery(suppliedSessionId, data.activeTurnId)
      })
      .catch(() => undefined)
  }, [effectiveUserId, requests, suppliedSessionId])

  useEffect(() => {
    if (!state.eventSequenceGap || !sessionId || !state.activeTurnId) return
    void requests.pollTurnRecovery(sessionId, state.activeTurnId)
  }, [requests, sessionId, state.activeTurnId, state.eventSequenceGap])

  useEffect(() => {
    mountedRef.current = true
    if (lifecycleAbortRef.current?.signal.aborted) lifecycleAbortRef.current = new AbortController()
    return () => {
      mountedRef.current = false
      lifecycleAbortRef.current?.abort()
      contextGenerationRef.current += 1
      requests.activeTurnAbortRef.current?.abort()
      useDocumentStore.getState().setMutationLocked(false)
    }
  }, [])

  const startRequest = useCallback(async (request: AgentStartRequest | AgentStartQueuedRequest, userMessage: AgentChatMessage | undefined) => {
    if (userMessage && request.type === "start") {
      dispatch({ type: "START_TURN", turnId: request.turnId, userMessage })
    } else if (userMessage && request.type === "start_queued") {
      dispatch({ type: "START_QUEUED_TURN", userMessage })
    }
    return new Promise<boolean>((resolve) => {
      requests.ackTurnRef.current = { resolve }
      void requests.executeAgentRequest(request).then((ok) => {
        if (!ok) {
          requests.ackTurnRef.current?.resolve(false)
          requests.ackTurnRef.current = null
        }
      }).catch(() => {
        requests.ackTurnRef.current?.resolve(false)
        requests.ackTurnRef.current = null
      })
    })
  }, [requests])

  const prepareTurn = useCallback(async () => {
    useDocumentStore.getState().setMutationLocked(true)
    try {
      let savedDraftVersion = useDocumentStore.getState().cloudVersion ?? 0
      if (saveBarrierRef.current) {
        const barrier = await saveBarrierRef.current()
        if (!barrier.success) {
          useDocumentStore.getState().setMutationLocked(false)
          dispatch({ type: "REQUEST_FAILED", code: "DRAFT_SAVE_FAILED", message: "The document could not be saved before the AI turn." })
          return null
        }
        savedDraftVersion = barrier.version
      } else {
        await saveNowRef.current?.()
      }

      const document = currentDocument(editorRef.current, content, title, publishing, variables)
      const baseDigest = computeDocumentDigest(document)
      turnBaseDigestRef.current = baseDigest
      return { document, savedDraftVersion, baseDigest }
    } catch (error) {
      useDocumentStore.getState().setMutationLocked(false)
      logger.warn("[agent-runtime] pre-turn save failed", { error: error instanceof Error ? error.message : "unknown" })
      dispatch({ type: "REQUEST_FAILED", code: "DRAFT_SAVE_FAILED", message: "The document could not be saved before the AI turn." })
      return null
    }
  }, [content, draftId, editorRef, publishing, saveBarrierRef, saveNowRef, title, variables])

  const startTurn = useCallback(async (text: string, attachments?: InputAttachment[]) => {
    if (!user) {
      requireAuth()
      return false
    }
    const sid = sessionRef.current ?? crypto.randomUUID()
    if (!sessionRef.current) {
      setSessionId(sid)
      sessionRef.current = sid
      // Mark the session created by this turn as local so the controlled
      // session effect does not invalidate the in-flight preparation when the
      // parent receives onSessionIdChange on the next render.
      previousSuppliedSessionRef.current = sid
      onSessionIdChange?.(sid)
    }
    const generation = ++contextGenerationRef.current
    const prepared = await prepareTurn()
    if (!prepared) return false
    if (!mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) {
      useDocumentStore.getState().setMutationLocked(false)
      return false
    }
    const tid = nextTurnId()
    const agentMessage = scopeAgentMessage(text, scopeBlockIdsRef.current)
    const userMessage = snapshotUserMessage(`msg-user-${tid}`, tid, agentMessage, attachments)
    const wireDocument = toAgentDocumentSnapshot(prepared.document)
    const request: AgentStartRequest = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "start",
      sessionId: sid,
      turnId: tid,
      draftId: draftIdRef.current,
      modelPreference: selectedModelPreference,
      reasoningEffort,
      message: agentMessage,
      attachments: canonicalAttachments(attachments),
      savedDraftVersion: prepared.savedDraftVersion,
      baseDigest: prepared.baseDigest,
      document: wireDocument,
    }
    const accepted = startRequest(request, userMessage)
    savePreTurnSnapshot(prepared.document, draftId, text, sid)
    return accepted
  }, [contextGenerationRef, draftIdRef, onSessionIdChange, prepareTurn, reasoningEffort, requireAuth, selectedModelPreference, startRequest, user, variables])

  const startQueuedTurn = useCallback(async (submissionId?: string) => {
    if (!user) {
      requireAuth()
      return false
    }
    const sid = sessionRef.current
    if (!sid) return false
    const submission = submissionId ? queueRef.current?.submissions.find((item) => item.id === submissionId) : queueRef.current?.submissions.find((item) => item.status === "pending")
    const selectedSubmissionId = submission?.id
    const generation = ++contextGenerationRef.current
    const prepared = await prepareTurn()
    if (!prepared) return false
    if (!mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) {
      useDocumentStore.getState().setMutationLocked(false)
      return false
    }
    const request: AgentStartQueuedRequest = {
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "start_queued",
      sessionId: sid,
      submissionId: selectedSubmissionId,
      draftId: draftIdRef.current,
      savedDraftVersion: prepared.savedDraftVersion,
      baseDigest: prepared.baseDigest,
      document: toAgentDocumentSnapshot(prepared.document),
    }
    const userMessage = submission ? {
      id: `msg-user-queued-${submission.id}`,
      turnId: "",
      role: "user" as const,
      kind: "text" as const,
      text: submission.message,
      attachments: (submission.attachments ?? []).map((attachment) => ({ filename: attachment.filename || "file", preview: attachment.url, text: "" })),
    } : undefined
    const accepted = startRequest(request, userMessage)
    savePreTurnSnapshot(prepared.document, draftId, submission?.message ?? "", sid)
    return accepted
  }, [contextGenerationRef, draftIdRef, prepareTurn, requireAuth, startRequest, user])

  const handleInsertAttachment = useCallback((attachment: ParsedAttachment) => {
    if (!attachment.preview) return
    const node = { id: crypto.randomUUID(), type: "img", url: attachment.preview, ...(attachment.filename ? { caption: [{ text: attachment.filename }] } : {}), children: [{ text: "" }] }
    if (editorRef.current) editorRef.current.tf.insertNodes(node, { select: true })
    else onOperation?.({ type: "insertNodes", nodes: [node] })
    toast.success(`Inserted "${attachment.filename || "image"}" into document`)
  }, [onOperation])

  return {
    state,
    sessionId,
    authOpen,
    setAuthOpen,
    selectedModelPreference,
    setSelectedModelPreference,
    compileRetryNeeded: commit.compileRetryNeeded,
    conflictState: commit.conflictState,
    startTurn,
    startQueuedTurn,
    answerQuestion: commit.answerQuestion,
    continueTurn: commit.continueTurn,
    cancelTurn: commit.cancelTurn,
    handleInsertAttachment,
    handleApplyConflict: commit.handleApplyConflict,
    handleDiscardConflict: commit.handleDiscardConflict,
    retryTurn: commit.retryTurn,
    requireAuth,
    serverConfirmedSessionRef: requests.serverConfirmedSessionRef,
    queueRef,
  }
}
