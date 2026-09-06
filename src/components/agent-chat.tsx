import { useCallback, useEffect, useRef, useState } from "react"
import type { Value } from "platejs"
import { CONTENT_SCHEMA, VARIABLE_SCHEMA, type PublishingSettings, type VariableDefinition } from "@/editor/document/schema"
import { computeDocumentDigest } from "@/lib/document-digest"
import { Button } from "@/components/ui/button"
import { ChatInput, type InputAttachment } from "@/components/chat-input"
import { ChatMessage, type ChatMessageKind, type ParsedAttachment } from "@/components/chat-message"
import { SpinnerGapIcon, CursorIcon, XIcon, PencilSimpleIcon } from "@phosphor-icons/react"
import { getApiUrl } from "@/lib/api-url"
import { useAuth } from "@/lib/auth"
import { uploadWithRetry } from "@/lib/upload-service"
import { decodeAgentEvent, SseParser, type ClientAgentEvent } from "@/lib/agent-stream"
import { hashAgentRequest, AGENT_PROTOCOL_VERSION, normalizeAgentMessages } from "@/types/agent-protocol"
import type { ReasoningEffort } from "@/types/models"
import { SignInDialog } from "@/components/sign-in-dialog"

export interface PlateAgentOperation {
  type?: string
  nodes?: Value
  node?: unknown
  nodeId?: string
  nodeIds?: string[]
  beforeId?: string
  afterId?: string
  title?: string
  publishing?: PublishingSettings
  variables?: VariableDefinition[]
  templateId?: string
}

type AgentDocumentState = { content: Value; title: string; publishing: PublishingSettings; variables: VariableDefinition[] }
type CoarseStatus = "idle" | "thinking" | "waiting" | "compiling"
export type AgentTurnPhase = "idle" | "queued" | "running" | "waiting_user" | "waiting_compile" | "waiting_continue" | "completed" | "failed" | "cancelled"

interface Message {
  id: string
  role: "user" | "assistant"
  text: string
  turnId?: string
  kind?: ChatMessageKind
  attachments?: ParsedAttachment[]
  question?: string
  questionId?: string
  options?: string[]
}

interface QueuedMessage { text: string; attachments?: InputAttachment[] }

interface ActiveTurn {
  turnId: string
  generation: number
  baseDigest: string
  expectedDigest: string
  controller: AbortController
  acknowledged: boolean
  terminal: boolean
  cancelRequested: boolean
  visibleOutcome: boolean
  seenEventIds: Set<number>
  userText?: string
  userAttachments?: InputAttachment[]
  resumeToken?: string
  questionId?: string
  resolveAck?: (accepted: boolean) => void
}

function sameAttachments(left?: InputAttachment[], right?: InputAttachment[]): boolean {
  if ((left?.length ?? 0) !== (right?.length ?? 0)) return false
  return (left ?? []).every((attachment, index) => {
    const other = right?.[index]
    return Boolean(other && attachment.id === other.id && attachment.filename === other.filename && attachment.preview === other.preview && attachment.contentType === other.contentType)
  })
}

export interface AgentChatProps {
  content?: Value
  title: string
  publishing?: PublishingSettings
  variables?: VariableDefinition[]
  onContentChange?: (content: Value) => void
  /** Returns the editor's actual state after applying an operation. Plate may normalize operation payloads. */
  onOperation?: (operation: PlateAgentOperation) => AgentDocumentState | void
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: PublishingSettings | ((previous: PublishingSettings) => PublishingSettings)) => void
  onVariablesChange?: (variables: VariableDefinition[]) => void
  /** Returns the editor's actual state after applying a snapshot. */
  onStateSnapshot?: (state: AgentDocumentState) => AgentDocumentState | void
  documentRevision?: number
  documentCloudVersion?: number
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
  embedded?: boolean
  sessionId?: string | null
  onSessionIdChange?: (id: string | null) => void
  draftId?: string
  onStatusChange?: (status: CoarseStatus) => void
  onComplete?: (title: string, publishing: PublishingSettings) => Promise<{ success: boolean; error?: string; diagnostics?: unknown[] }>
  /** Host surfaces can open their existing sign-in dialog from this callback. */
  onAuthRequired?: () => void
  modelPreference?: string
  reasoningEffort?: ReasoningEffort
  onReasoningEffortChange?: (effort: ReasoningEffort) => void
  active?: boolean
}

function nodeId(node: unknown): string | undefined {
  return typeof node === "object" && node !== null && typeof (node as { id?: unknown }).id === "string"
    ? (node as { id: string }).id
    : undefined
}

function randomId(): string {
  try { return crypto.randomUUID() } catch { return `${Date.now()}-${Math.random().toString(36).slice(2)}` }
}

let turnSequence = 0
function nextTurnId(): string {
  // Keep a local sequence alongside the UUID so a retry can never reuse a
  // turn id even in environments with a stubbed/non-random UUID provider.
  return `${randomId()}-${turnSequence++}`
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

function sessionMessagesToClient(value: unknown): Message[] {
  return normalizeAgentMessages(value).flatMap((message) => {
    let text = typeof message.content === "string" ? message.content : ""
    const parts = Array.isArray(message.content) ? message.content : []
    const textParts = parts.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => String(part.text))
    if (!text && textParts.length) text = textParts.join("")
    const attachments = parts.filter((part) => (part.type === "image_ref" || part.type === "file_ref") && typeof part.url === "string").map((part) => ({ filename: typeof part.filename === "string" ? part.filename : "attachment", preview: String(part.url), text: "" }))
    if (!text) {
      const ask = parts.find((part) => part.type === "tool-call" && part.toolName === "askUser")
      if (ask && typeof ask.args === "object" && ask.args && typeof (ask.args as { question?: unknown }).question === "string") text = String((ask.args as { question: string }).question)
    }
    if (!text && attachments.length === 0) return []
    return [{ id: message.id, role: message.role === "user" ? "user" : "assistant", text, ...(message.turnId ? { turnId: message.turnId } : {}), ...(attachments.length ? { attachments } : {}) } satisfies Message]
  })
}

export function AgentChat({ content = [], title, publishing = {}, variables = [], onContentChange, onOperation, onStateSnapshot, onTitleChange, onPublishingChange, onVariablesChange, documentRevision, documentCloudVersion, open, onOpenChange, hideTrigger = false, embedded = false, sessionId: suppliedSessionId, onSessionIdChange, draftId = "draft", onStatusChange, onComplete, onAuthRequired, modelPreference = "auto", reasoningEffort = "medium", onReasoningEffortChange, active = true }: AgentChatProps) {
  const { effectiveUserId, user } = useAuth()
  const [sessionId, setSessionId] = useState<string | null>(suppliedSessionId ?? null)
  const [messages, setMessages] = useState<Message[]>([])
  const [phase, setPhase] = useState<AgentTurnPhase>("idle")
  const [error, setError] = useState<string | null>(null)
  const [continuation, setContinuation] = useState<{ token: string; reason: string } | null>(null)
  const [, setQuestion] = useState<{ id: string; text: string; options?: string[] } | null>(null)
  const [queuedMessage, setQueuedMessage] = useState<QueuedMessage | null>(null)
  const [editingQueued, setEditingQueued] = useState(false)
  const [newResponse, setNewResponse] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const activeTurnRef = useRef<ActiveTurn | null>(null)
  const generationRef = useRef(0)
  const previousSuppliedSessionIdRef = useRef<string | null | undefined>(suppliedSessionId)
  const internalSessionUpdateRef = useRef<string | null | undefined>(undefined)
  const sessionRef = useRef(sessionId); sessionRef.current = sessionId
  const contentRef = useRef(content); contentRef.current = content
  const titleRef = useRef(title); titleRef.current = title
  const publishingRef = useRef(publishing); publishingRef.current = publishing
  const variablesRef = useRef(variables); variablesRef.current = variables
  const phaseRef = useRef(phase); phaseRef.current = phase
  const queuedMessageRef = useRef(queuedMessage); queuedMessageRef.current = queuedMessage
  const retryTurnRef = useRef<ActiveTurn | null>(null)
  const reasoningEffortRef = useRef<ReasoningEffort>(reasoningEffort)
  reasoningEffortRef.current = reasoningEffort

  const requireAuth = useCallback(() => {
    setError("Sign in to use the AI agent.")
    if (onAuthRequired) onAuthRequired()
    else setAuthOpen(true)
  }, [onAuthRequired])
  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)

  const setTurnPhase = useCallback((next: AgentTurnPhase) => {
    phaseRef.current = next
    setPhase(next)
    const coarse: CoarseStatus = next === "running" || next === "queued" ? "thinking" : next === "waiting_compile" ? "compiling" : next === "waiting_user" || next === "waiting_continue" ? "waiting" : "idle"
    onStatusChange?.(coarse)
  }, [onStatusChange])

  // Route changes invalidate every outstanding callback. An internally
  // acknowledged new session is exempt so route updates cannot clear the
  // response that just started in that session.
  useEffect(() => {
    if (suppliedSessionId === undefined) return
    if (internalSessionUpdateRef.current === suppliedSessionId) {
      internalSessionUpdateRef.current = undefined
      previousSuppliedSessionIdRef.current = suppliedSessionId
      return
    }
    if (previousSuppliedSessionIdRef.current === suppliedSessionId) return
    previousSuppliedSessionIdRef.current = suppliedSessionId
    generationRef.current += 1
    const staleTurn = activeTurnRef.current
    staleTurn?.resolveAck?.(false)
    staleTurn?.controller.abort()
    activeTurnRef.current = null
    retryTurnRef.current = null
    sessionRef.current = suppliedSessionId
    setSessionId(suppliedSessionId)
    setMessages([])
    setContinuation(null)
    setQuestion(null)
    setQueuedMessage(null)
    setError(null)
    setTurnPhase("idle")
  }, [setTurnPhase, suppliedSessionId])

  useEffect(() => () => { activeTurnRef.current?.controller.abort() }, [])

  const appendMessage = useCallback((message: Message) => {
    setMessages((previous) => {
      const index = previous.findIndex((item) => item.id === message.id)
      if (index < 0) return [...previous, message]
      const next = [...previous]; next[index] = { ...next[index], ...message }; return next
    })
  }, [])

  const appendAssistantDelta = useCallback((turn: ActiveTurn, text: string) => {
    if (!text) return
    turn.visibleOutcome = true
    const id = `turn:${turn.turnId}:assistant`
    setMessages((previous) => {
      const index = previous.findIndex((item) => item.id === id)
      if (index < 0) return [...previous, { id, role: "assistant", text, turnId: turn.turnId, kind: "normal" }]
      const next = [...previous]; next[index] = { ...next[index], text: next[index].text + text }; return next
    })
  }, [])

  const acknowledge = useCallback((turn: ActiveTurn) => {
    if (!turn.acknowledged) {
      turn.acknowledged = true
      if (turn.userText || turn.userAttachments?.length) {
        appendMessage({
          id: `turn:${turn.turnId}:user`, role: "user", text: turn.userText ?? "", turnId: turn.turnId,
          ...(turn.userAttachments?.length ? { attachments: turn.userAttachments.map((attachment) => ({ filename: attachment.filename, preview: attachment.preview, text: "" })) } : {}),
        })
      }
    }
    turn.resolveAck?.(true)
    turn.resolveAck = undefined
  }, [appendMessage])

  const applyOperation = useCallback((operation: PlateAgentOperation) => {
    const current = [...contentRef.current]
    const ids = current.map(nodeId)
    const indexOf = (id?: string) => id ? ids.indexOf(id) : -1
    let next = current
    switch (operation.type) {
      case "insertNodes": {
        const nodes = Array.isArray(operation.nodes) ? operation.nodes : []
        const target = operation.beforeId ?? operation.afterId
        const targetIndex = indexOf(target)
        const index = targetIndex < 0 ? next.length : targetIndex + (operation.afterId ? 1 : 0)
        next = [...next.slice(0, index), ...nodes, ...next.slice(index)]
        break
      }
      case "replaceNode": {
        const index = indexOf(operation.nodeId)
        if (index >= 0 && operation.node) { next = [...next]; next.splice(index, 1, operation.node as Value[number]) }
        break
      }
      case "removeNodes": {
        const remove = new Set(operation.nodeIds ?? [])
        next = next.filter((node) => !remove.has(nodeId(node) ?? ""))
        break
      }
      case "moveNodes": {
        const move = new Set(operation.nodeIds ?? [])
        const moving = next.filter((node) => move.has(nodeId(node) ?? ""))
        const remaining = next.filter((node) => !move.has(nodeId(node) ?? ""))
        const target = operation.beforeId ?? operation.afterId
        const targetIndex = target ? remaining.findIndex((node) => nodeId(node) === target) : -1
        const index = targetIndex < 0 ? remaining.length : targetIndex + (operation.afterId ? 1 : 0)
        next = [...remaining.slice(0, index), ...moving, ...remaining.slice(index)]
        break
      }
      case "selectTemplate": {
        const first = current[0] as { type?: unknown; children?: Array<{ text?: unknown }> } | undefined
        const isEmpty = current.length === 0 || (current.length === 1 && (first?.type === "p" || first?.type === "paragraph") && Array.isArray(first.children) && (first.children.length === 0 || (first.children.length === 1 && first.children[0]?.text === "")))
        if (!isEmpty) break
        next = (Array.isArray(operation.nodes) ? operation.nodes : []) as Value
        if (operation.publishing) publishingRef.current = operation.publishing
        break
      }
      case "setTitle": if (typeof operation.title === "string") titleRef.current = operation.title; break
      case "setPublishing": if (operation.publishing) publishingRef.current = { ...publishingRef.current, ...operation.publishing }; break
      case "setVariables": if (Array.isArray(operation.variables)) variablesRef.current = operation.variables; break
    }
    if (next !== current) { contentRef.current = next; if (!onOperation) onContentChange?.(next) }
    if (!onOperation) {
      if (operation.type === "setTitle" && typeof operation.title === "string") onTitleChange(operation.title)
      if (operation.type === "setPublishing" && operation.publishing) onPublishingChange?.(publishingRef.current)
      if (operation.type === "setVariables" && Array.isArray(operation.variables)) onVariablesChange?.(operation.variables)
      if (operation.type === "selectTemplate" && operation.publishing) onPublishingChange?.(operation.publishing)
    }
    const appliedState = onOperation?.(operation)
    if (appliedState) { contentRef.current = appliedState.content; titleRef.current = appliedState.title; publishingRef.current = appliedState.publishing; variablesRef.current = appliedState.variables }
  }, [onContentChange, onOperation, onPublishingChange, onTitleChange, onVariablesChange])

  const applySnapshotEvent = useCallback((event: ClientAgentEvent, turn: ActiveTurn): boolean => {
    const candidate = event as ClientAgentEvent & { content?: unknown }
    if (!Array.isArray(candidate.content)) return true
    if (event.baseDigest && event.baseDigest !== turn.baseDigest) return false
    const nextVariables = Array.isArray(event.variables) ? event.variables : variablesRef.current
    const snapshot = CONTENT_SCHEMA.safeParse(candidate.content).success && nextVariables.every((variable) => VARIABLE_SCHEMA.safeParse(variable).success)
      ? { content: candidate.content as Value, title: typeof event.title === "string" ? event.title : titleRef.current, publishing: (event.publishing ?? publishingRef.current) as PublishingSettings, variables: nextVariables as VariableDefinition[] }
      : null
    if (!snapshot) return false
    if (event.documentDigest && computeDocumentDigest(snapshot) !== event.documentDigest) return false
    if (computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current }) !== turn.expectedDigest) return false
    contentRef.current = snapshot.content; titleRef.current = snapshot.title; publishingRef.current = snapshot.publishing; variablesRef.current = snapshot.variables
    const appliedState = onStateSnapshot?.(snapshot)
    if (appliedState) { contentRef.current = appliedState.content; titleRef.current = appliedState.title; publishingRef.current = appliedState.publishing; variablesRef.current = appliedState.variables }
    turn.expectedDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
    return true
  }, [onStateSnapshot])

  const loadSession = useCallback(async (id: string, generation: number) => {
    // A session id learned from the first durable stream event is an internal
    // acknowledgement, not a request to hydrate over the response currently
    // being rendered. The hydration effect can otherwise race stream EOF and
    // replace freshly appended messages with the empty pre-session response.
    if (internalSessionUpdateRef.current === id) return
    const turnAtStart = activeTurnRef.current
    if (turnAtStart && turnAtStart.generation === generation) return
    try {
      const response = await fetch(getApiUrl(`/api/sessions/${id}`), { credentials: "same-origin", headers: { "x-user-id": effectiveUserId } })
      if (!response.ok || generation !== generationRef.current || sessionRef.current !== id || activeTurnRef.current || turnAtStart) return
      const data = await response.json() as { messages?: unknown; status?: string; agentContinuationToken?: string | null; agentContinuationReason?: string | null; activeTurnId?: string; activeTurnStatus?: string }
      const loaded = sessionMessagesToClient(data.messages)
      setMessages((local) => {
        const merged = new Map(loaded.map((message) => [message.id, message]))
        for (const message of local) if (!merged.has(message.id)) merged.set(message.id, message)
        return [...merged.values()]
      })
      if (data.status === "waiting") setTurnPhase("waiting_user")
      if (data.agentContinuationToken) { setContinuation({ token: data.agentContinuationToken, reason: data.agentContinuationReason || "continue" }); setTurnPhase("waiting_continue") }
      if (data.activeTurnId && ["queued", "running"].includes(data.activeTurnStatus ?? "")) {
        const recovery = await fetch(getApiUrl(`/api/sessions/${id}/turns/${data.activeTurnId}`), { credentials: "same-origin", headers: { "x-user-id": effectiveUserId } }).catch(() => null)
        if (recovery?.ok && generation === generationRef.current && sessionRef.current === id && !activeTurnRef.current) {
          const recovered = await recovery.json() as { turn?: { status?: string; errorCode?: string; errorMessage?: string }; messages?: unknown }
          const status = recovered.turn?.status
          const recoveredMessages = sessionMessagesToClient(recovered.messages)
          if (recoveredMessages.length > 0) {
            setMessages((local) => {
              const merged = new Map(local.map((message) => [message.id, message]))
              for (const message of recoveredMessages) merged.set(message.id, message)
              return [...merged.values()]
            })
          }
          if (status === "completed") setTurnPhase("completed")
          else if (status === "cancelled") setTurnPhase("cancelled")
          else if (status === "failed") { setTurnPhase("failed"); setError(friendlyError(recovered.turn?.errorCode, recovered.turn?.errorMessage)) }
          else { setTurnPhase("failed"); setError("A previous agent turn was interrupted. Its saved messages are shown; retry when ready.") }
        }
      }
    } catch {
      if (generation === generationRef.current && sessionRef.current === id) setError("Unable to load this chat. Try again to recover it.")
    }
  }, [effectiveUserId, setTurnPhase])

  useEffect(() => { if (sessionId && active) void loadSession(sessionId, generationRef.current) }, [active, loadSession, sessionId])

  const recoverTurn = useCallback(async (turn: ActiveTurn): Promise<boolean> => {
    if (!sessionRef.current || turn.generation !== generationRef.current) return false
    try {
      const response = await fetch(getApiUrl(`/api/sessions/${sessionRef.current}/turns/${turn.turnId}`), { credentials: "same-origin", headers: { "x-user-id": effectiveUserId } })
      if (!response.ok) return false
      const data = await response.json() as { turn?: { status?: string; errorCode?: string; errorMessage?: string }; messages?: unknown }
      if (turn.generation !== generationRef.current || activeTurnRef.current !== turn) return false
      const status = data.turn?.status
      if (status === "completed") {
        turn.terminal = true; turn.resolveAck?.(true); turn.resolveAck = undefined; setTurnPhase("completed")
        const recovered = sessionMessagesToClient(data.messages)
        if (recovered.length > 0) {
          setMessages((local) => {
            const merged = new Map(local.map((message) => [message.id, message]))
            for (const message of recovered) merged.set(message.id, message)
            return [...merged.values()]
          })
        }
        if (!turn.visibleOutcome && !recovered.some((message) => message.role === "assistant" && (!message.turnId || message.turnId === turn.turnId))) {
          appendMessage({ id: `turn:${turn.turnId}:recovered`, role: "assistant", text: "Completed successfully.", turnId: turn.turnId, kind: "complete" })
        }
        return true
      }
      if (status === "cancelled") { turn.terminal = true; turn.resolveAck?.(true); turn.resolveAck = undefined; setTurnPhase("cancelled"); appendMessage({ id: `turn:${turn.turnId}:cancelled`, role: "assistant", text: "Turn cancelled.", turnId: turn.turnId, kind: "cancelled" }); return true }
      if (status === "failed") { turn.terminal = true; turn.resolveAck?.(false); turn.resolveAck = undefined; setTurnPhase("failed"); setError(friendlyError(data.turn?.errorCode, data.turn?.errorMessage)); return true }
      return false
    } catch { return false }
  }, [appendMessage, effectiveUserId, loadSession, setTurnPhase])

  const finishTurn = useCallback((turn: ActiveTurn, successful: boolean) => {
    if (activeTurnRef.current !== turn) return
    if (!successful && !turn.terminal && turn.generation === generationRef.current) retryTurnRef.current = turn
    else retryTurnRef.current = null
    activeTurnRef.current = null
    const queued = queuedMessageRef.current
    if (successful && queued) {
      const next = queued
      queuedMessageRef.current = null
      setQueuedMessage(null); setEditingQueued(false)
      queueMicrotask(() => { void sendMessage(next.text, next.attachments) })
    }
  }, [])

  const sendMessage = useCallback(async (text: string, attachments?: InputAttachment[], continuationToken?: string, resumeType?: "answer" | "compile_result"): Promise<boolean> => {
    const trimmed = text.trim()
    if (!trimmed && !attachments?.length && !continuationToken && !resumeType) return false
    if (!user) { requireAuth(); return false }

    const generation = generationRef.current
    const existing = activeTurnRef.current
    const retry = !existing && retryTurnRef.current && retryTurnRef.current.generation === generation && retryTurnRef.current.userText === trimmed && sameAttachments(retryTurnRef.current.userAttachments, attachments)
      ? retryTurnRef.current
      : null
    if (!existing && retryTurnRef.current && !retry) retryTurnRef.current = null
    const implicitAnswer = Boolean(existing && phaseRef.current === "waiting_user" && !continuationToken && !resumeType)
    const isResume = Boolean(existing && (continuationToken || resumeType || implicitAnswer))
    if (existing && !isResume) return false
    if (implicitAnswer) { setQuestion(null); setTurnPhase("queued") }
    const digest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
    const turn: ActiveTurn = existing ?? retry ?? { turnId: nextTurnId(), generation, baseDigest: digest, expectedDigest: digest, controller: new AbortController(), acknowledged: false, terminal: false, cancelRequested: false, visibleOutcome: false, seenEventIds: new Set<number>(), userText: trimmed, userAttachments: attachments }
    if (!existing) activeTurnRef.current = turn
    if (retry) retryTurnRef.current = null
    turn.controller = new AbortController()
    turn.terminal = false
    turn.cancelRequested = false
    turn.seenEventIds.clear()
    if (!existing) setTurnPhase("queued")
    setError(null)
    const requestType = resumeType ?? (continuationToken ? "continue" : implicitAnswer ? "answer" : "user_message")
    const request: Record<string, unknown> = {
      protocolVersion: AGENT_PROTOCOL_VERSION, type: requestType, sessionId: sessionRef.current ?? undefined, draftId, turnId: turn.turnId,
      documentRevision, documentCloudVersion, documentDigest: turn.baseDigest, content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current,
      modelPreference, reasoningEffort: reasoningEffortRef.current,
      ...(requestType === "user_message" ? { message: trimmed || "Please apply the attached context.", attachments: (attachments ?? []).map(({ filename, preview, contentType }) => ({ filename, url: preview, contentType })) } : {}),
      ...(requestType === "continue" || requestType === "compile_result" ? { resumeToken: continuationToken ?? turn.resumeToken } : {}),
      ...(requestType === "answer" ? { questionId: turn.questionId, answer: trimmed, resumeToken: turn.resumeToken } : {}),
      ...(requestType === "compile_result" ? { ok: true, diagnostics: [] } : {}),
    }
    if (requestType === "answer" && trimmed) {
      // Answers are first-class chat messages, while the durable turn remains
      // the same idempotent unit as the question that requested the answer.
      appendMessage({ id: `turn:${turn.turnId}:answer:${turn.questionId ?? "question"}`, role: "user", text: trimmed, turnId: turn.turnId })
    }
    // Resolve this promise at durable `turn_started`, not at stream EOF. The
    // composer can then clear only after the server has accepted the turn,
    // while the response continues to render in the background.
    const ackPromise = new Promise<boolean>((resolve) => { turn.resolveAck = resolve })
    const appendWarning = (message: string, kind: ChatMessageKind = "warning") => appendMessage({ id: `turn:${turn.turnId}:${kind}:${randomId()}`, role: "assistant", text: message, turnId: turn.turnId, kind })
    const markStale = () => {
      setError("The document changed while the agent was working. The agent result was not applied."); setTurnPhase("failed"); turn.terminal = true
      const currentSession = sessionRef.current
      if (currentSession) void fetch(getApiUrl(`/api/agent/${currentSession}/turns/${turn.turnId}/cancel`), { method: "POST", credentials: "same-origin", headers: { "x-user-id": effectiveUserId } }).catch(() => undefined)
    }
    const documentStillMatches = () => computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current }) === turn.expectedDigest

    const runRequest = async (): Promise<boolean> => {
      if (generation !== generationRef.current || activeTurnRef.current !== turn) return false
      let response: Response
      try {
        response = await fetch(getApiUrl("/api/agent"), { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify(request), signal: turn.controller.signal })
      } catch (caught) {
        if (turn.cancelRequested || (caught as Error).name === "AbortError") { turn.resolveAck?.(turn.acknowledged); turn.resolveAck = undefined; return turn.acknowledged }
        turn.resolveAck?.(false); turn.resolveAck = undefined
        setError(friendlyError(undefined, caught instanceof Error ? caught.message : undefined)); setTurnPhase("failed"); return false
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string; code?: string; message?: string }
        // An HTTP response is a terminal rejection for this turn: the API
        // did not accept it into the durable stream. Do not offer the same
        // idempotency key on a subsequent composer submission, since some
        // endpoints persist rejected turn ids and will answer with 409.
        // Network/stream failures below intentionally remain retryable with
        // the same id when the server may have accepted the request.
        turn.terminal = true
        turn.resolveAck?.(false); turn.resolveAck = undefined
        setError(friendlyError(data.code ?? data.error, data.message ?? data.error, response.status)); setTurnPhase("failed"); return false
      }
      const reader = response.body?.getReader()
      if (!reader) { turn.resolveAck?.(false); turn.resolveAck = undefined; setError("The agent stream was unavailable. Your message is preserved; retry when ready."); setTurnPhase("failed"); return false }
      setTurnPhase("running")
      const parser = new SseParser(); const decoder = new TextDecoder(); let terminalEvent = false; let compileEvent: ClientAgentEvent | null = null
      try {
        while (true) {
          const result = await reader.read()
          let chunkText = decoder.decode(result.value ?? new Uint8Array(), { stream: true })
          if (result.done) chunkText += decoder.decode()
          const records = parser.feed(chunkText)
          if (result.done) records.push(...parser.flush())
          for (const record of records) {
            const event = decodeAgentEvent(record.data)
            if (!event || generation !== generationRef.current || activeTurnRef.current !== turn) continue
            if (event.turnId && event.turnId !== turn.turnId) continue
            if (event.sessionId) {
              if (sessionRef.current && event.sessionId !== sessionRef.current) continue
              if (!sessionRef.current) { internalSessionUpdateRef.current = event.sessionId; sessionRef.current = event.sessionId; setSessionId(event.sessionId); onSessionIdChange?.(event.sessionId) }
            }
            if (typeof event.eventId === "number") { if (turn.seenEventIds.has(event.eventId)) continue; turn.seenEventIds.add(event.eventId) }
            // Once a terminal outcome has been observed, late provider or
            // proxy chunks must not resurrect output after cancellation,
            // failure, or a stale-document rejection.
            if (turn.terminal && event.type !== "heartbeat") continue
            if (event.type === "turn_started") { acknowledge(turn); continue }
            if (event.type === "text" && typeof event.content === "string") { appendAssistantDelta(turn, event.content); continue }
            if (event.type === "operation" && event.operation) {
              if ((event.baseDigest && event.baseDigest !== turn.baseDigest) || !documentStillMatches()) { markStale(); continue }
              if (!onStateSnapshot) applyOperation(event.operation as PlateAgentOperation)
              continue
            }
            if ((event.type === "operation_batch" || event.type === "operations_applied") && Array.isArray(event.operations)) {
              if ((event.baseDigest && event.baseDigest !== turn.baseDigest) || !documentStillMatches()) { markStale(); continue }
              if (event.type === "operations_applied" && !applySnapshotEvent(event, turn)) { markStale(); continue }
              // A v2 operation batch may intentionally carry only a digest
              // (the full snapshot is recovered from the durable session).
              // Apply each operation through the host callback in that case;
              // the legacy operations_applied event with a snapshot remains
              // authoritative and is handled above.
              if (event.type === "operation_batch" && (!onStateSnapshot || !(event as { content?: unknown }).content)) {
                for (const operation of event.operations) applyOperation(operation as PlateAgentOperation)
                turn.expectedDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
              }
              if (event.operations.length > 0) {
                turn.visibleOutcome = true
                appendMessage({ id: `turn:${turn.turnId}:operations:${event.eventId ?? randomId()}`, role: "assistant", text: `Applied ${event.operations.length} document ${event.operations.length === 1 ? "update" : "updates"}.`, turnId: turn.turnId, kind: "complete" })
              }
              continue
            }
            if (event.type === "compile_request" || event.type === "compile_requested") { compileEvent = event; setTurnPhase("waiting_compile"); continue }
            if (event.type === "question") {
              const questionText = event.question || event.message || "The agent needs your input."
              turn.questionId = event.questionId; turn.resumeToken = event.resumeToken ?? event.token
              setQuestion({ id: turn.questionId ?? randomId(), text: questionText, options: event.options })
              appendMessage({ id: `turn:${turn.turnId}:question`, role: "assistant", text: questionText, turnId: turn.turnId, kind: "question", question: questionText, questionId: turn.questionId, options: event.options })
              setTurnPhase("waiting_user"); terminalEvent = true; continue
            }
            if (event.type === "continuation_available") {
              turn.resumeToken = event.token ?? event.resumeToken
              if (turn.resumeToken) setContinuation({ token: turn.resumeToken, reason: event.reason ?? "continue" })
              setTurnPhase("waiting_continue"); terminalEvent = true; continue
            }
            if (event.type === "warning") { appendWarning(event.message || "The agent reported a warning."); continue }
            if (event.type === "error" || event.type === "tool_error") { appendWarning(friendlyError(event.code, event.message), "error"); setError(friendlyError(event.code, event.message)); setTurnPhase("failed"); turn.terminal = true; terminalEvent = true; continue }
            if (event.type === "cancelled") { appendWarning(event.message || "Turn cancelled.", "cancelled"); setTurnPhase("cancelled"); turn.terminal = true; terminalEvent = true; continue }
            if (event.type === "complete") {
              if (event.outcome === "waiting_user") { setTurnPhase("waiting_user"); terminalEvent = true; continue }
              if (event.outcome === "waiting_continue") { setTurnPhase("waiting_continue"); terminalEvent = true; continue }
              if (event.outcome === "waiting_compile") { setTurnPhase("waiting_compile"); terminalEvent = true; continue }
              if (event.baseDigest && event.baseDigest !== turn.baseDigest) { markStale(); continue }
              if (!applySnapshotEvent(event, turn)) { markStale(); continue }
              const message = typeof event.message === "string" && event.message.trim() ? event.message : "Done."
              if (message !== "Done." || !turn.visibleOutcome) {
                appendMessage({ id: `turn:${turn.turnId}:complete`, role: "assistant", text: message, turnId: turn.turnId, kind: "complete" })
                turn.visibleOutcome = true
              }
              setTurnPhase("completed"); turn.terminal = true; terminalEvent = true
              if (onComplete && !compileEvent) {
                const result = await onComplete(event.title ?? titleRef.current, event.publishing ?? publishingRef.current)
                if (!result.success) { setError(result.error || "Compilation failed"); setTurnPhase("failed"); turn.terminal = true }
              }
            }
          }
          if (result.done) break
        }
      } catch (caught) {
        if (turn.cancelRequested || (caught as Error).name === "AbortError") { turn.resolveAck?.(turn.acknowledged); turn.resolveAck = undefined; return turn.acknowledged }
        turn.resolveAck?.(false); turn.resolveAck = undefined
        setError("The agent connection was interrupted. Your message is preserved; retry when ready.")
        setTurnPhase("failed")
        return false
      } finally { reader.releaseLock() }
      if (compileEvent && !turn.cancelRequested) {
        const token = compileEvent.token ?? compileEvent.resumeToken
        if (!token) { setError("The agent requested compilation, but no resume token was provided."); setTurnPhase("failed"); return false }
        turn.resumeToken = token
        const result = await onComplete?.(compileEvent.title ?? titleRef.current, compileEvent.publishing ?? publishingRef.current)
        const diagnostics = result && !result.success ? (result.diagnostics ?? [result.error ?? "Compilation failed"]).map(String) : []
        request.type = "compile_result"; request.resumeToken = token; request.ok = diagnostics.length === 0; request.diagnostics = diagnostics
        delete request.message; delete request.attachments; delete request.requestHash
        request.requestHash = await hashAgentRequest(request)
        return runRequest()
      }
      if (!terminalEvent && !turn.cancelRequested) {
        const recovered = await recoverTurn(turn)
        if (!recovered) { setError("The agent connection ended before completion. Your message is preserved; retry when ready."); setTurnPhase("failed"); return false }
      }
      return turn.acknowledged && ["completed", "cancelled", "waiting_user", "waiting_continue"].includes(phaseRef.current)
    }
    void (async () => {
      try {
        request.requestHash = await hashAgentRequest(request)
        const result = await runRequest()
        if (activeTurnRef.current === turn && (turn.terminal || phaseRef.current === "failed")) finishTurn(turn, result)
      } catch (caught) {
        turn.resolveAck?.(false); turn.resolveAck = undefined
        if (activeTurnRef.current === turn) { setError("The agent request failed. Your message is preserved; retry when ready."); setTurnPhase("failed"); finishTurn(turn, false) }
      }
    })()
    return ackPromise
  }, [acknowledge, appendAssistantDelta, appendMessage, applyOperation, applySnapshotEvent, draftId, documentCloudVersion, documentRevision, effectiveUserId, finishTurn, modelPreference, onComplete, onSessionIdChange, onStateSnapshot, recoverTurn, requireAuth, setTurnPhase, user])

  const queueMessage = useCallback((text: string, attachments?: InputAttachment[]): boolean => {
    if (!activeTurnRef.current) return false
    // The ref is the synchronous in-flight guard; state may not have flushed
    // yet when two Enter/click events arrive in the same task.
    if (queuedMessageRef.current) { setError("Only one message can be queued. Edit or cancel it before adding another."); return false }
    const next = { text, attachments }
    queuedMessageRef.current = next
    setQueuedMessage(next); setEditingQueued(false); return true
  }, [])

  const cancelTurn = useCallback(() => {
    const turn = activeTurnRef.current
    if (!turn) return
    turn.cancelRequested = true; turn.terminal = true; turn.resolveAck?.(false); turn.resolveAck = undefined; turn.controller.abort(); setTurnPhase("cancelled")
    appendMessage({ id: `turn:${turn.turnId}:cancelled`, role: "assistant", text: "Turn cancelled.", turnId: turn.turnId, kind: "cancelled" })
    const currentSession = sessionRef.current
    if (currentSession) void fetch(getApiUrl(`/api/agent/${currentSession}/turns/${turn.turnId}/cancel`), { method: "POST", credentials: "same-origin", headers: { "x-user-id": effectiveUserId } }).catch(() => undefined)
    finishTurn(turn, true)
  }, [appendMessage, effectiveUserId, finishTurn, setTurnPhase])

  const answerQuestion = useCallback((answer: string) => {
    const turn = activeTurnRef.current
    if (!turn || phaseRef.current !== "waiting_user" || !turn.questionId || !turn.resumeToken) return
    setQuestion(null); setTurnPhase("queued"); void sendMessage(answer, undefined, turn.resumeToken, "answer")
  }, [sendMessage, setTurnPhase])

  const continueTurn = useCallback(() => {
    const next = continuation
    if (!next || phaseRef.current !== "waiting_continue") return
    setContinuation(null); setTurnPhase("queued"); void sendMessage("", undefined, next.token)
  }, [continuation, sendMessage, setTurnPhase])

  const handleScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    isNearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    if (isNearBottomRef.current) setNewResponse(false)
  }, [])
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    if (isNearBottomRef.current) element.scrollTop = element.scrollHeight
    else if (phase === "running") setNewResponse(true)
  }, [messages, phase])

  const hasMessages = messages.length > 0
  const turnActive = Boolean(activeTurnRef.current) && ["queued", "running", "waiting_user", "waiting_compile", "waiting_continue"].includes(phase)
  const feedback = (turnActive || continuation || error) ? <div className="mx-auto w-full max-w-3xl space-y-2 px-4" aria-live="polite">
    {turnActive && <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><SpinnerGapIcon className="size-3 animate-spin" />Working on the document…</div>}
    {continuation && phase === "waiting_continue" && <Button variant="outline" size="sm" onClick={continueTurn}>Continue agent work</Button>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div> : null
  const panel = <div className={hasMessages ? "flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col justify-center"}>
    {hasMessages && <div ref={scrollRef} onScroll={handleScroll} className="relative min-h-0 flex-1 overflow-y-auto"><div className="mx-auto w-full max-w-3xl space-y-3 p-4">
      {messages.map((message) => <ChatMessage key={message.id} role={message.role} content={message.text} attachments={message.attachments} kind={message.kind} question={message.question} questionId={message.questionId} options={message.options} onAnswer={answerQuestion} />)}
      {feedback}
    </div>{newResponse && <Button variant="outline" size="sm" className="sticky bottom-2 left-1/2 -translate-x-1/2" onClick={() => { isNearBottomRef.current = true; setNewResponse(false); if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight }}>New response</Button>}</div>}
    {!hasMessages && feedback}
    {queuedMessage && <div className="mx-auto mb-2 w-full max-w-3xl rounded-lg border border-border/70 bg-muted/30 p-2 text-xs" aria-label="Queued message">
      {editingQueued ? <textarea aria-label="Edit queued message" value={queuedMessage.text} onChange={(event) => { const next = { ...queuedMessage, text: event.target.value }; queuedMessageRef.current = next; setQueuedMessage(next) }} className="mb-2 min-h-14 w-full rounded border bg-background p-2" /> : <p className="whitespace-pre-wrap">{queuedMessage.text || "Attachment-only message"}</p>}
      {queuedMessage.attachments?.length ? <p className="mt-1 text-muted-foreground">{queuedMessage.attachments.map((attachment) => attachment.filename).join(", ")}</p> : null}
      <div className="mt-1 flex gap-1"><Button variant="ghost" size="xs" onClick={() => setEditingQueued((value) => !value)} aria-label={editingQueued ? "Save queued message" : "Edit queued message"}><PencilSimpleIcon className="size-3" />{editingQueued ? "Save" : "Edit"}</Button><Button variant="ghost" size="xs" onClick={() => { queuedMessageRef.current = null; setQueuedMessage(null); setEditingQueued(false) }} aria-label="Cancel queued message"><XIcon className="size-3" />Cancel</Button></div>
    </div>}
    <div className="mx-auto w-full max-w-3xl"><ChatInput onSend={sendMessage} onQueue={queueMessage} onAbort={turnActive ? cancelTurn : undefined} requiresAuth={!user} onAuthRequired={requireAuth} blockSend={turnActive && phase !== "waiting_user"} modelName={user?.plan === "premium" ? "GPT-5.6 Luna" : "GPT-5.4 Mini"} reasoningEffort={reasoningEffort} onReasoningEffortChange={onReasoningEffortChange} onUploadAttachment={(file, attachmentId, onProgress) => uploadWithRetry(attachmentId, file, { type: file.type === "application/pdf" ? "chat-attachment" : "chat-image", compress: true, onProgress }).then((result) => result.url)} placeholder="Ask for document edits…" userPlan={user?.plan ?? "anonymous"} /></div>
    <SignInDialog open={authOpen} onOpenChange={setAuthOpen} title="Sign in to use the AI agent" description="Sign in to chat with the document agent and keep your work synced." />
  </div>
  if (embedded) return panel
  return <>{!hideTrigger && <Button variant="outline" size="icon-sm" onClick={() => onOpenChange?.(!open)} aria-label="Open AI agent"><CursorIcon className="size-4" /></Button>}{open && panel}</>
}
