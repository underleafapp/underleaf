import { useCallback, useEffect, useRef, useState } from "react"
import type { MutableRefObject, RefObject } from "react"
import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/contracts/document/schema"
import type {
  AgentCompileResultRequest,
  DocumentSnapshotV2,
} from "@/contracts/agent/protocol"
import { AGENT_PROTOCOL_VERSION } from "@/contracts/agent/protocol"
import { formatAgentCompileDiagnostics } from "@/lib/agent-compile-diagnostics"
import { getApiCredentials, getApiUrl } from "@/lib/api-url"
import { computeDocumentDigest } from "@/lib/document-digest"
import { useDocumentStore } from "@/editor/document/store"
import { applyAgentSnapshot } from "@/editor/document/apply-agent-snapshot"
import { logger } from "@/lib/client-logger"
import { fetchTurnRecovery, readTurnSnapshotRecovery } from "./agent-client"
import {
  COMPLETED_SNAPSHOT_RETRY_DELAYS_MS,
  expectedAppliedSnapshotDigest,
  liveAppliedSnapshotDigest,
  parseStagedSnapshot,
  StagedSnapshotIntegrityError,
  snapshotDigest,
  type StagedAgentSnapshot,
  waitForAgentRetry,
} from "./snapshots"
import type {
  AgentRuntimeConflict,
  AgentRuntimeDispatch,
  AgentRuntimeQueuePort,
  AgentSnapshotState,
} from "./runtime-types"
import type { AgentTurnSnapshotRecovery } from "@/contracts/agent/protocol"
import type { AgentRequestRuntime } from "./use-agent-requests"
import type { AgentControllerState } from "@/components/agent-controller"
import { toDocumentSnapshotData, toEditorDocumentSnapshot } from "./agent-document"

interface CommitOptions {
  state: AgentControllerState
  dispatch: AgentRuntimeDispatch
  sessionId: string | null
  effectiveUserId: string
  draftIdRef: MutableRefObject<string>
  sessionRef: MutableRefObject<string | null>
  contextGenerationRef: MutableRefObject<number>
  mountedRef: RefObject<boolean>
  lifecycleAbortRef: MutableRefObject<AbortController | null>
  editorRef: MutableRefObject<PlateEditor | undefined>
  saveNowRef: MutableRefObject<(() => Promise<void>) | undefined>
  saveBarrierRef: MutableRefObject<(() => Promise<{ success: boolean; version: number }>) | undefined>
  turnBaseDigestRef: MutableRefObject<string>
  content: Value
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: PublishingSettings) => void
  onVariablesChange?: (variables: VariableDefinition[]) => void
  onStateSnapshot?: (state: AgentSnapshotState) => unknown | Promise<unknown>
  onComplete?: (
    title: string,
    publishing: PublishingSettings,
    content?: Value,
    variables?: VariableDefinition[],
  ) => Promise<{ success: boolean; error?: string; diagnostics?: unknown[] }>
  queueRef: MutableRefObject<AgentRuntimeQueuePort | null>
  requests: AgentRequestRuntime
}

function agentCommitErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return "SNAPSHOT_COMMIT_FAILED"
  if (error.name === "StagedSnapshotIntegrityError") return "STAGED_SNAPSHOT_INVALID"
  if (error.name === "SNAPSHOT_VERIFICATION_FAILED") return "SNAPSHOT_VERIFICATION_FAILED"
  if (error.name === "FINAL_COMPILE_FAILED") return "FINAL_COMPILE_FAILED"
  return "SNAPSHOT_COMMIT_FAILED"
}

export interface AgentCommitRuntime {
  conflictState: AgentRuntimeConflict | null
  compileRetryNeeded: boolean
  answerQuestion: (answer: string) => void
  continueTurn: () => void
  cancelTurn: () => Promise<void>
  handleApplyConflict: () => Promise<void>
  handleDiscardConflict: () => Promise<void>
  retryTurn: () => void
}

export function useAgentCommit({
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
}: CommitOptions): AgentCommitRuntime {
  const [conflictState, setConflictState] = useState<AgentRuntimeConflict | null>(null)
  const [compileRetryNeeded, setCompileRetryNeeded] = useState(false)
  const executingCompileTokenRef = useRef<string | null>(null)
  const committingTurnIdRef = useRef<string | null>(null)

  const reconcileAndReadLiveState = useCallback(async (stagedSnapshot: DocumentSnapshotV2, generation: number) => {
    if (generation !== contextGenerationRef.current || !mountedRef.current) return null
    const document = toEditorDocumentSnapshot(stagedSnapshot)
    await onStateSnapshot?.({
      ...document,
    })
    if (generation !== contextGenerationRef.current) return null

    const latestStore = useDocumentStore.getState()
    if (onTitleChange && onTitleChange !== latestStore.setTitle) onTitleChange(document.title)
    if (onPublishingChange && onPublishingChange !== latestStore.setPublishing) onPublishingChange(document.publishing)
    if (onVariablesChange && onVariablesChange !== latestStore.setVariables) onVariablesChange(document.variables)

    const reconciledStore = useDocumentStore.getState()
    const liveEditor = editorRef.current
    return {
      content: liveEditor ? liveEditor.children : document.content,
      title: reconciledStore.title || document.title,
      publishing: reconciledStore.publishing || document.publishing,
      variables: reconciledStore.variables || document.variables,
    }
  }, [contextGenerationRef, editorRef, onPublishingChange, onStateSnapshot, onTitleChange, onVariablesChange])

  const commitTurnSnapshot = useCallback(async (sid: string, tid: string, stagedSnapshot: StagedAgentSnapshot, baseDraftDigest: string) => {
    const generation = contextGenerationRef.current
    if (sessionRef.current !== sid || generation !== contextGenerationRef.current || !mountedRef.current) return
    const { snapshot: normalizedSnapshot } = parseStagedSnapshot(stagedSnapshot)
    const editor = editorRef.current
    const store = useDocumentStore.getState()
    const expectedDigest = snapshotDigest(normalizedSnapshot)
    const currentDigest = useDocumentStore.getState().globalRevision >= 0
      ? computeDocumentDigest({
        content: editor?.children ?? content,
        title: store.title || title,
        publishing: store.publishing || publishing,
        variables: store.variables || variables,
      })
      : expectedDigest
    const alreadyApplied = currentDigest === expectedDigest
    if (baseDraftDigest && currentDigest !== baseDraftDigest && !alreadyApplied) {
      setConflictState({ stagedSnapshot, baseDraftDigest })
      useDocumentStore.getState().setMutationLocked(false)
      return
    }

    if (generation !== contextGenerationRef.current || sessionRef.current !== sid || !mountedRef.current) return

    if (editor && !alreadyApplied) {
      applyAgentSnapshot(editor, toDocumentSnapshotData(normalizedSnapshot))
    } else if (!editor && !alreadyApplied) {
      const document = toEditorDocumentSnapshot(normalizedSnapshot)
      store.setTitle(document.title)
      store.setPublishing(document.publishing)
      store.setVariables(document.variables)
    }

    const liveState = await reconcileAndReadLiveState(normalizedSnapshot, generation)
    if (!liveState) return
    if (liveAppliedSnapshotDigest(normalizedSnapshot, liveState) !== expectedAppliedSnapshotDigest(normalizedSnapshot)) {
      const error = new Error("The agent result could not be verified after it was applied. Your document was not marked complete; reload the turn to retry.")
      error.name = "SNAPSHOT_VERIFICATION_FAILED"
      throw error
    }

    let saveOk = true
    if (saveBarrierRef.current) saveOk = (await saveBarrierRef.current()).success
    else {
      await saveNowRef.current?.()
      const savedStore = useDocumentStore.getState()
      if (saveNowRef.current) saveOk = savedStore.globalRevision === savedStore.savedRevision && savedStore.saveStatus === "saved"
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
      logger.warn("[agent-chat] final compilation failed", { error: compileResult.error ? "reported" : "unknown", diagnostics: compileResult.diagnostics?.length ?? 0 })
      const error = new Error("The document was saved, but final compilation failed. Reload the turn to retry.")
      error.name = "FINAL_COMPILE_FAILED"
      throw error
    }

    const acknowledgement = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), {
      method: "POST",
      credentials: getApiCredentials(),
      headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId },
      body: JSON.stringify({ acknowledged: true }),
    })
    if (!acknowledgement.ok) throw new Error("Your edits were saved, but the turn could not be acknowledged. Reload the turn to retry.")
    const acknowledged = await acknowledgement.json().catch(() => ({})) as { acknowledged?: boolean }
    if (acknowledged.acknowledged === false) throw new Error("Your edits were saved, but the turn could not be acknowledged. Reload the turn to retry.")
    if (generation !== contextGenerationRef.current) return

    useDocumentStore.getState().setMutationLocked(false)
    setConflictState(null)
    dispatch({ type: "SETTLE_TURN" })
    void queueRef.current?.promoteNext(undefined, true)
  }, [content, contextGenerationRef, dispatch, editorRef, effectiveUserId, onComplete, publishing, queueRef, reconcileAndReadLiveState, saveBarrierRef, saveNowRef, sessionRef, title])

  useEffect(() => {
    if (state.phase !== "waiting_compile" || !state.activeCompileRequest || !state.activeTurnId || !sessionId) return
    if (executingCompileTokenRef.current === state.activeCompileRequest.resumeToken) return
    executingCompileTokenRef.current = state.activeCompileRequest.resumeToken
    setCompileRetryNeeded(false)
    const generation = contextGenerationRef.current
    const request = state.activeCompileRequest
    const sid = sessionId
    const tid = state.activeTurnId

    void (async () => {
      try {
        const signal = lifecycleAbortRef.current?.signal
        if (!signal || signal.aborted || !mountedRef.current) return
        const recoveryResponse = await fetchTurnRecovery(sid, tid, effectiveUserId, signal)
        if (!recoveryResponse.ok) throw new Error("Failed to load staged snapshot for compilation")
        const recovery = await readTurnSnapshotRecovery(recoveryResponse)
        const staged = recovery.stagedSnapshot
        if (!staged) throw new Error("The staged document is unavailable; compilation could not be verified.")
        if (!onComplete) throw new Error("PDF compilation is unavailable in this editor.")
        const { snapshot } = parseStagedSnapshot(staged)
        if (request.snapshot && snapshotDigest(snapshot) !== request.snapshot.digest) throw new Error("The staged document changed before compilation. Please retry.")
        if (signal.aborted || generation !== contextGenerationRef.current || sessionRef.current !== sid || !mountedRef.current) return
        const document = toEditorDocumentSnapshot(snapshot)
        const result = await onComplete(document.title, document.publishing, document.content, document.variables)
        if (signal.aborted || generation !== contextGenerationRef.current || sessionRef.current !== sid || !mountedRef.current) return
        dispatch({ type: "CLEAR_ACTIVE_COMPILE" })
        const compileRequest: AgentCompileResultRequest = {
          protocolVersion: AGENT_PROTOCOL_VERSION,
          type: "compile_result",
          sessionId: sid,
          turnId: tid,
          draftId: draftIdRef.current,
          resumeToken: request.resumeToken,
          ok: result.success,
          diagnostics: formatAgentCompileDiagnostics(result),
        }
        if (!await requests.executeAgentRequest(compileRequest) && generation === contextGenerationRef.current) setCompileRetryNeeded(true)
      } catch (error) {
        if (generation !== contextGenerationRef.current || sessionRef.current !== sid) return
        dispatch({ type: "CLEAR_ACTIVE_COMPILE" })
        const compileRequest: AgentCompileResultRequest = {
          protocolVersion: AGENT_PROTOCOL_VERSION,
          type: "compile_result",
          sessionId: sid,
          turnId: tid,
          draftId: draftIdRef.current,
          resumeToken: request.resumeToken,
          ok: false,
          diagnostics: [error instanceof Error ? error.message.slice(0, 10_000) : "Direct compilation request failed"],
        }
        if (!await requests.executeAgentRequest(compileRequest) && generation === contextGenerationRef.current) setCompileRetryNeeded(true)
      }
    })()
  }, [contextGenerationRef, dispatch, draftIdRef, effectiveUserId, lifecycleAbortRef, mountedRef, onComplete, requests, sessionId, sessionRef, state.activeCompileRequest, state.activeTurnId, state.phase])

  useEffect(() => {
    if (state.phase !== "completed" || !state.activeTurnId || !sessionId) {
      if (state.phase === "completed") useDocumentStore.getState().setMutationLocked(false)
      return
    }
    const sid = sessionId
    const tid = state.activeTurnId
    if (committingTurnIdRef.current === tid) return
    committingTurnIdRef.current = tid
    const generation = contextGenerationRef.current
    const signal = lifecycleAbortRef.current?.signal
    if (!signal || signal.aborted) return
    dispatch({ type: "BEGIN_COMMIT" })

    void (async () => {
      try {
        let snapshotToCommit: StagedAgentSnapshot | null = null
        let baseDigest = turnBaseDigestRef.current
        if (state.terminalDocument && Array.isArray(state.terminalDocument.content)) {
          parseStagedSnapshot(state.terminalDocument)
          snapshotToCommit = state.terminalDocument
        } else {
          let lastRecovery: AgentTurnSnapshotRecovery | null = null
          let lastError: Error | null = null
          for (let attempt = 0; attempt < COMPLETED_SNAPSHOT_RETRY_DELAYS_MS.length; attempt += 1) {
            if (signal.aborted || !mountedRef.current || generation !== contextGenerationRef.current || sessionRef.current !== sid) return
            if (attempt > 0 && !(await waitForAgentRetry(COMPLETED_SNAPSHOT_RETRY_DELAYS_MS[attempt], signal))) return
            try {
              const response = await fetchTurnRecovery(sid, tid, effectiveUserId, signal)
              if (!response.ok) {
                lastError = new Error(`Snapshot recovery failed (${response.status}).`)
                continue
              }
              const recovery = await readTurnSnapshotRecovery(response)
              lastRecovery = recovery
              if (recovery.stagedSnapshot && Array.isArray(recovery.stagedSnapshot.content)) {
                parseStagedSnapshot(recovery.stagedSnapshot)
                snapshotToCommit = recovery.stagedSnapshot
                if (recovery.snapshotMetadata?.baseDraftDigest) baseDigest = recovery.snapshotMetadata.baseDraftDigest
                break
              }
              lastError = new Error("The completed turn has no staged document yet.")
            } catch (error) {
              if (signal.aborted) return
              if (error instanceof StagedSnapshotIntegrityError) throw error
              lastError = error instanceof Error ? error : new Error(String(error))
            }
          }
          if (!snapshotToCommit && lastError) logger.warn("[agent-chat] completed snapshot recovery exhausted", { sessionId: sid, turnId: tid, status: lastRecovery?.status, error: lastError.message })
        }
        if (signal.aborted || generation !== contextGenerationRef.current) return
        if (!snapshotToCommit) throw new Error("The completed document could not be loaded. Reopen this conversation to retry retrieving your edits.")
        await commitTurnSnapshot(sid, tid, snapshotToCommit, baseDigest)
      } catch (error) {
        if (signal.aborted || generation !== contextGenerationRef.current) return
        useDocumentStore.getState().setMutationLocked(false)
        committingTurnIdRef.current = null
        dispatch({ type: "REQUEST_FAILED", code: agentCommitErrorCode(error), message: error instanceof Error ? error.message : "Could not apply the agent's edits. Reopen this conversation to retry." })
      }
    })()
  }, [commitTurnSnapshot, contextGenerationRef, dispatch, lifecycleAbortRef, mountedRef, requests, sessionId, sessionRef, state.activeTurnId, state.phase, state.terminalDocument, turnBaseDigestRef])

  useEffect(() => {
    if (state.phase === "idle" || state.phase === "failed" || state.phase === "cancelled") {
      committingTurnIdRef.current = null
      useDocumentStore.getState().setMutationLocked(false)
    }
  }, [state.phase])

  const answerQuestion = useCallback((answer: string) => {
    const question = state.activeQuestion
    const sid = sessionId
    const tid = state.activeTurnId
    if (!question || !sid || !tid) return
    dispatch({ type: "CLEAR_ACTIVE_QUESTION" })
    useDocumentStore.getState().setMutationLocked(true)
    void requests.executeAgentRequest({ protocolVersion: AGENT_PROTOCOL_VERSION, type: "answer", sessionId: sid, turnId: tid, draftId: draftIdRef.current, resumeToken: question.resumeToken, questionId: question.questionId, answer })
  }, [dispatch, draftIdRef, requests, sessionId, state.activeQuestion, state.activeTurnId])

  const continueTurn = useCallback(() => {
    const continuation = state.activeContinuation
    const sid = sessionId
    const tid = state.activeTurnId
    if (!continuation || !sid || !tid) return
    dispatch({ type: "CLEAR_ACTIVE_CONTINUATION" })
    useDocumentStore.getState().setMutationLocked(true)
    void requests.executeAgentRequest({ protocolVersion: AGENT_PROTOCOL_VERSION, type: "continue", sessionId: sid, turnId: tid, draftId: draftIdRef.current, resumeToken: continuation.resumeToken })
  }, [dispatch, draftIdRef, requests, sessionId, state.activeContinuation, state.activeTurnId])

  const cancelTurn = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    if (!tid) return
    contextGenerationRef.current += 1
    executingCompileTokenRef.current = null
    setCompileRetryNeeded(false)
    requests.activeTurnAbortRef.current?.abort()
    requests.activeTurnAbortRef.current = null
    useDocumentStore.getState().setMutationLocked(false)
    if (!sid) return
    try {
      const response = await fetch(getApiUrl(`/api/agent/${sid}/turns/${tid}/cancel`), { method: "POST", credentials: getApiCredentials(), headers: { "x-user-id": effectiveUserId } })
      await requests.pollTurnRecovery(sid, tid)
      if (!response.ok) return
    } catch {
      await requests.pollTurnRecovery(sid, tid)
    }
  }, [contextGenerationRef, effectiveUserId, requests, sessionId, state.activeTurnId])

  const handleApplyConflict = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    const generation = contextGenerationRef.current
    const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
    if (!conflictState || !sid || !tid || !editorRef.current || !isCurrent()) return
    try {
      const snapshot = parseStagedSnapshot(conflictState.stagedSnapshot).snapshot
      applyAgentSnapshot(editorRef.current, toDocumentSnapshotData(snapshot))
      const liveState = await reconcileAndReadLiveState(snapshot, generation)
      if (!liveState) return
      if (liveAppliedSnapshotDigest(snapshot, liveState) !== expectedAppliedSnapshotDigest(snapshot)) {
        const error = new Error("The AI result could not be verified after applying it. Reload the turn to retry.")
        error.name = "SNAPSHOT_VERIFICATION_FAILED"
        throw error
      }
      let saved = true
      if (saveBarrierRef.current) saved = (await saveBarrierRef.current()).success
      else {
        await saveNowRef.current?.()
        const store = useDocumentStore.getState()
        saved = store.globalRevision === store.savedRevision && store.saveStatus === "saved"
      }
      if (!isCurrent()) return
      if (!saved) {
        useDocumentStore.getState().setMutationLocked(false)
        dispatch({ type: "REQUEST_FAILED", code: "SNAPSHOT_SAVE_FAILED", message: "Failed to save the AI changes." })
        return
      }
      const acknowledgement = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), { method: "POST", credentials: getApiCredentials(), headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify({ acknowledged: true }) })
      if (!isCurrent() || !acknowledgement.ok) throw new Error("Your edits were saved, but the turn could not be acknowledged.")
      const acknowledged = await acknowledgement.json().catch(() => ({})) as { acknowledged?: boolean }
      if (acknowledged.acknowledged === false) throw new Error("Your edits were saved, but the turn could not be acknowledged.")
    } catch (error) {
      if (isCurrent()) {
        useDocumentStore.getState().setMutationLocked(false)
        dispatch({ type: "REQUEST_FAILED", code: error instanceof Error && error.name === "SNAPSHOT_VERIFICATION_FAILED" ? "SNAPSHOT_VERIFICATION_FAILED" : "CONFLICT_ACKNOWLEDGEMENT_FAILED", message: error instanceof Error ? error.message : "Your edits were saved, but the turn could not be acknowledged." })
      }
      return
    }
    if (!isCurrent()) return
    setConflictState(null)
    dispatch({ type: "SETTLE_TURN" })
    void queueRef.current?.promoteNext(undefined, true)
  }, [conflictState, contextGenerationRef, dispatch, effectiveUserId, editorRef, queueRef, reconcileAndReadLiveState, saveBarrierRef, saveNowRef, sessionId, sessionRef, state.activeTurnId])

  const handleDiscardConflict = useCallback(async () => {
    const sid = sessionId
    const tid = state.activeTurnId
    const generation = contextGenerationRef.current
    const isCurrent = () => generation === contextGenerationRef.current && sessionRef.current === sid
    if (!conflictState || !sid || !tid || !isCurrent()) return
    try {
      const response = await fetch(getApiUrl(`/api/sessions/${sid}/turns/${tid}`), { method: "POST", credentials: getApiCredentials(), headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify({ acknowledged: true }) })
      if (!isCurrent() || !response.ok) throw new Error("The turn could not be acknowledged. Please retry before starting another turn.")
      const acknowledged = await response.json().catch(() => ({})) as { acknowledged?: boolean }
      if (acknowledged.acknowledged === false) throw new Error("The turn could not be acknowledged. Please retry before starting another turn.")
    } catch (error) {
      if (isCurrent()) {
        useDocumentStore.getState().setMutationLocked(false)
        dispatch({ type: "REQUEST_FAILED", code: "CONFLICT_ACKNOWLEDGEMENT_FAILED", message: error instanceof Error ? error.message : "The turn could not be acknowledged. Please retry before starting another turn." })
      }
      return
    }
    if (!isCurrent()) return
    setConflictState(null)
    dispatch({ type: "SETTLE_TURN" })
    void queueRef.current?.promoteNext(undefined, true)
  }, [conflictState, contextGenerationRef, dispatch, effectiveUserId, queueRef, sessionId, sessionRef, state.activeTurnId])

  const retryTurn = useCallback(() => {
    executingCompileTokenRef.current = null
    setCompileRetryNeeded(false)
    committingTurnIdRef.current = null
    if (sessionId && state.activeTurnId) void requests.pollTurnRecovery(sessionId, state.activeTurnId)
  }, [requests, sessionId, state.activeTurnId])

  return { conflictState, compileRetryNeeded, answerQuestion, continueTurn, cancelTurn, handleApplyConflict, handleDiscardConflict, retryTurn }
}
