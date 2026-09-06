import { useCallback, useEffect, useRef, useState } from "react"
import type { Value } from "platejs"
import { CONTENT_SCHEMA, VARIABLE_SCHEMA, type PublishingSettings, type VariableDefinition } from "@/editor/document/schema"
import { computeDocumentDigest } from "@/lib/document-digest"
import { Button } from "@/components/ui/button"
import { ChatInput, type InputAttachment } from "@/components/chat-input"
import { ChatMessage } from "@/components/chat-message"
import { SpinnerGapIcon, CursorIcon } from "@phosphor-icons/react"
import { getApiUrl } from "@/lib/api-url"
import { useAuth } from "@/lib/auth"
import { uploadWithRetry } from "@/lib/upload-service"

export interface PlateAgentOperation { type?: string; nodes?: Value; node?: unknown; nodeId?: string; nodeIds?: string[]; beforeId?: string; afterId?: string; title?: string; publishing?: PublishingSettings; variables?: VariableDefinition[]; templateId?: string }

type AgentDocumentState = { content: Value; title: string; publishing: PublishingSettings; variables: VariableDefinition[] }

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
  onStatusChange?: (status: "idle" | "thinking" | "waiting" | "compiling") => void
  onComplete?: (title: string, publishing: PublishingSettings) => Promise<{ success: boolean; error?: string }>
  active?: boolean
}

interface Message { role: "user" | "assistant"; text: string }

function nodeId(node: unknown): string | undefined { return typeof node === "object" && node !== null && typeof (node as { id?: unknown }).id === "string" ? (node as { id: string }).id : undefined }

export function AgentChat({ content = [], title, publishing = {}, variables = [], onContentChange, onOperation, onStateSnapshot, onTitleChange, onPublishingChange, onVariablesChange, documentRevision, documentCloudVersion, open, onOpenChange, hideTrigger = false, embedded = false, sessionId: suppliedSessionId, onSessionIdChange, draftId, onStatusChange, onComplete, active = true }: AgentChatProps) {
  const { effectiveUserId, user } = useAuth()
  const [sessionId, setSessionId] = useState<string | null>(suppliedSessionId ?? null)
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState<"idle" | "thinking" | "waiting" | "compiling">("idle")
  const [error, setError] = useState<string | null>(null)
  const [continuation, setContinuation] = useState<{ token: string; reason: string } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const contentRef = useRef(content); contentRef.current = content
  const titleRef = useRef(title); titleRef.current = title
  const publishingRef = useRef(publishing); publishingRef.current = publishing
  const variablesRef = useRef(variables); variablesRef.current = variables
  const statusRef = useRef(status); statusRef.current = status
  const sessionRef = useRef(sessionId); sessionRef.current = sessionId

  const setAgentStatus = useCallback((next: typeof status) => { statusRef.current = next; setStatus(next); onStatusChange?.(next) }, [onStatusChange])
  useEffect(() => { if (suppliedSessionId !== undefined) { setSessionId(suppliedSessionId); sessionRef.current = suppliedSessionId } }, [suppliedSessionId])
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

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
        if (index >= 0 && operation.node) {
          next = [...next]; next.splice(index, 1, operation.node as Value[number])
        }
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
        const isEmpty = current.length === 0 || (
          current.length === 1 &&
          ((current[0] as { type?: unknown })?.type === "p" || (current[0] as { type?: unknown })?.type === "paragraph") &&
          Array.isArray((current[0] as { children?: unknown })?.children) &&
          (((current[0] as { children?: unknown[] })?.children?.length === 0) || ((current[0] as { children?: Array<{ text?: unknown }> })?.children?.length === 1 && (current[0] as { children?: Array<{ text?: unknown }> })?.children?.[0]?.text === ""))
        )
        if (!isEmpty) break
        const nodes = Array.isArray(operation.nodes) ? operation.nodes : []
        next = nodes as Value
        if (operation.publishing) {
          publishingRef.current = operation.publishing
          if (!onOperation) onPublishingChange?.(operation.publishing)
        }
        break
      }
      case "setTitle":
        if (typeof operation.title === "string") {
          titleRef.current = operation.title
          if (!onOperation) onTitleChange(operation.title)
        }
        break
      case "setPublishing":
        if (operation.publishing) {
          publishingRef.current = { ...publishingRef.current, ...operation.publishing }
          if (!onOperation) onPublishingChange?.(publishingRef.current)
        }
        break
      case "setVariables":
        if (Array.isArray(operation.variables)) {
          variablesRef.current = operation.variables
          if (!onOperation) onVariablesChange?.(operation.variables)
        }
        break
    }
    if (next !== current) {
      contentRef.current = next
      if (!onOperation) onContentChange?.(next)
    }
    // Keep a shadow of the state changed by streamed operation events. The
    // editor callback can update Plate/store state asynchronously, so the
    // shadow is what lets the following terminal snapshot distinguish an
    // agent edit from a concurrent user edit.
    const appliedState = onOperation?.(operation)
    if (appliedState) {
      contentRef.current = appliedState.content
      titleRef.current = appliedState.title
      publishingRef.current = appliedState.publishing
      variablesRef.current = appliedState.variables
    }
  }, [onContentChange, onOperation, onPublishingChange, onTitleChange, onVariablesChange])

  const loadSession = useCallback(async (id: string) => {
    const response = await fetch(getApiUrl(`/api/sessions/${id}`), { headers: { "x-user-id": effectiveUserId } })
    if (!response.ok) return
    const data = await response.json() as {
      messages?: Array<{ role?: string; content?: unknown }>
      status?: string
      agentContinuationToken?: string | null
      agentContinuationReason?: string | null
    }
    const loaded: Message[] = []
    for (const message of data.messages ?? []) {
      let text = ""
      if (typeof message.content === "string") {
        text = message.content
      } else if (Array.isArray(message.content)) {
        const textParts = message.content
          .filter((part): part is { type: string; text: string } => typeof part === "object" && part !== null && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string")
          .map((part) => part.text)
        text = textParts.join("")
        for (const part of message.content) {
          if (part && typeof part === "object" && (part as any).type === "image_ref" && typeof (part as any).url === "string") {
            const url = (part as any).url
            if (!text.includes(url)) {
              const filename = (part as any).filename || "image"
              text += (text ? "\n\n" : "") + `--- From: ${filename} ---\n--- Image: ${url} ---`
            }
          }
        }
        if (!text) {
          const askPart = message.content.find((part) => typeof part === "object" && part !== null && (part as { type?: unknown }).type === "tool-call" && (part as { toolName?: unknown }).toolName === "askUser") as { input?: { question?: string }; args?: { question?: string } } | undefined
          if (askPart) {
            text = askPart.input?.question || askPart.args?.question || ""
          }
        }
      }
      if (text && !text.startsWith("SYSTEM")) loaded.push({ role: message.role === "user" ? "user" : "assistant", text })
    }
    setMessages(loaded)
    if (data.status === "waiting") setAgentStatus("waiting")
    if (data.agentContinuationToken) {
      setContinuation({ token: data.agentContinuationToken, reason: data.agentContinuationReason || "continue" })
    }
  }, [effectiveUserId, setAgentStatus])
  useEffect(() => { if (sessionId && active) void loadSession(sessionId) }, [active, loadSession, sessionId])

  const sendMessage = useCallback(async (text: string, attachments?: InputAttachment[], continuationToken?: string) => {
    if (!text.trim() && !attachments?.length && !continuationToken) return
    abortRef.current?.abort()
    const controller = new AbortController(); abortRef.current = controller
    setError(null); setAgentStatus("thinking")
    const turnBaseDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
    let expectedDigest = turnBaseDigest
    let staleTurn = false
    if (text.trim()) {
      setMessages((previous) => [...previous, { role: "user", text }])
    }
    const uploaded = []
    try {
      for (const attachment of attachments ?? []) {
        if (attachment.contentType.startsWith("image/") && attachment.preview) uploaded.push({ filename: attachment.filename, url: attachment.preview, contentType: attachment.contentType, text: attachment.text })
      }
      const body = { sessionId: sessionRef.current ?? undefined, draftId, message: continuationToken ? undefined : (text || "Please apply the attached context."), continuationToken, content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current, documentRevision, documentCloudVersion, documentDigest: turnBaseDigest, attachments: uploaded, modelPreference: "auto" }
      let response = await fetch(getApiUrl("/api/agent"), { method: "POST", headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify(body), signal: controller.signal })
      if (response.status === 409) {
        const errorData = await response.clone().json().catch(() => ({})) as { error?: string }
        if (errorData.error === "SESSION_BUSY") {
          await new Promise((resolve) => setTimeout(resolve, 600))
          response = await fetch(getApiUrl("/api/agent"), { method: "POST", headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify(body), signal: controller.signal })
        }
      }
      if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string }; throw new Error(data.error || `Agent request failed (${response.status})`) }
      const reader = response.body?.getReader(); if (!reader) throw new Error("Agent stream was unavailable")
      const decoder = new TextDecoder(); let buffer = ""; let assistant = ""
      while (true) {
        const { value, done } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n\n"); buffer = lines.pop() ?? ""
        for (const line of lines) {
          const raw = line.split("\n").find((part) => part.startsWith("data: "))?.slice(6); if (!raw) continue
          let event: { type?: string; sessionId?: string; content?: string | Value; operation?: PlateAgentOperation; message?: string; title?: string; publishing?: PublishingSettings; variables?: VariableDefinition[]; token?: string; reason?: string; baseDigest?: string; documentDigest?: string; documentRevision?: number; documentCloudVersion?: number }
          try {
            event = JSON.parse(raw)
          } catch {
            continue
          }
          if (event.sessionId && event.sessionId !== sessionRef.current) { sessionRef.current = event.sessionId; setSessionId(event.sessionId); onSessionIdChange?.(event.sessionId) }
          if (event.type === "text" && typeof event.content === "string" && event.content) { const textContent = event.content; assistant += textContent; setMessages((previous) => { const last = previous[previous.length - 1]; return last?.role === "assistant" ? [...previous.slice(0, -1), { role: "assistant", text: last.text + textContent }] : [...previous, { role: "assistant", text: textContent }] }) }
          if (event.type === "operation" && event.operation) {
            if (event.baseDigest && event.baseDigest !== turnBaseDigest) staleTurn = true
            if (staleTurn) {
              setError("The document changed while the agent was working. Review the agent result before applying more edits.")
              setAgentStatus("idle")
            } else if (!onStateSnapshot) {
              // Legacy callers without an authoritative snapshot callback
              // still need streamed operations. The document editor always
              // supplies one, so it waits for the validated batch snapshot
              // instead of comparing raw operation JSON to Plate's normalized
              // value between events.
              applyOperation(event.operation)
              expectedDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
            }
          }
          if (event.type === "operations_applied" && Array.isArray(event.content) && typeof event.documentDigest === "string") {
            if (event.baseDigest && event.baseDigest !== turnBaseDigest) staleTurn = true
            if (computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current }) !== expectedDigest) staleTurn = true
            if (!staleTurn) {
              const variables = event.variables ?? variablesRef.current
              const snapshot = Array.isArray(variables)
                && CONTENT_SCHEMA.safeParse(event.content).success
                && variables.every((variable) => VARIABLE_SCHEMA.safeParse(variable).success)
                ? { content: event.content as Value, title: event.title ?? titleRef.current, publishing: event.publishing ?? publishingRef.current, variables }
                : null
              if (snapshot && computeDocumentDigest(snapshot) === event.documentDigest) {
                contentRef.current = snapshot.content
                titleRef.current = snapshot.title
                publishingRef.current = snapshot.publishing
                variablesRef.current = snapshot.variables
                const appliedState = onStateSnapshot?.(snapshot)
                if (appliedState) {
                  contentRef.current = appliedState.content
                  titleRef.current = appliedState.title
                  publishingRef.current = appliedState.publishing
                  variablesRef.current = appliedState.variables
                }
                expectedDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
              } else {
                staleTurn = true
              }
            }
          }
          if (event.type === "question") setAgentStatus("waiting")
          if (event.type === "continuation_available" && typeof event.token === "string") setContinuation({ token: event.token, reason: typeof event.reason === "string" ? event.reason : "continue" })
          if (event.type === "compile_request" || event.type === "complete") {
            if (event.baseDigest && event.baseDigest !== turnBaseDigest) staleTurn = true
            if (computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current }) !== expectedDigest) staleTurn = true
            if (!staleTurn && Array.isArray(event.content)) {
              const variables = event.variables ?? variablesRef.current
              const snapshot = typeof event.documentDigest === "string"
                && Array.isArray(variables)
                && CONTENT_SCHEMA.safeParse(event.content).success
                && variables.every((variable) => VARIABLE_SCHEMA.safeParse(variable).success)
                ? { content: event.content as Value, title: event.title ?? titleRef.current, publishing: event.publishing ?? publishingRef.current, variables }
                : null
              if (snapshot && computeDocumentDigest(snapshot) === event.documentDigest) {
                contentRef.current = snapshot.content
                titleRef.current = snapshot.title
                publishingRef.current = snapshot.publishing
                variablesRef.current = snapshot.variables
                const appliedState = onStateSnapshot?.(snapshot)
                if (appliedState) {
                  contentRef.current = appliedState.content
                  titleRef.current = appliedState.title
                  publishingRef.current = appliedState.publishing
                  variablesRef.current = appliedState.variables
                }
                expectedDigest = computeDocumentDigest({ content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, variables: variablesRef.current })
              } else {
                staleTurn = true
              }
            }
            if (staleTurn) {
              setError("The document changed while the agent was working. The agent result was not applied.")
              setAgentStatus("idle")
              continue
            }
            setAgentStatus("compiling")
            const result = await onComplete?.(event.title ?? titleRef.current, event.publishing ?? publishingRef.current)
            if (result && !result.success) void sendMessage(`SYSTEM: COMPILATION DIAGNOSIS\n${result.error ?? "Compilation failed"}`, undefined)
            else setAgentStatus("idle")
          }
          if (event.type === "error" || event.type === "tool_error") { setError(event.message || "The agent could not apply that edit."); setAgentStatus("idle") }
        }
      }
      if (assistant) setMessages((previous) => previous)
      if (abortRef.current === controller && statusRef.current === "thinking") setAgentStatus("idle")
    } catch (caught) {
      if (abortRef.current === controller && (caught as Error).name !== "AbortError") { setError(caught instanceof Error ? caught.message : "The agent request failed"); setAgentStatus("idle") }
    }
  }, [applyOperation, documentCloudVersion, documentRevision, draftId, effectiveUserId, onComplete, onSessionIdChange, onStateSnapshot, setAgentStatus])

  const panel = <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">{messages.length === 0 && <p className="text-sm text-muted-foreground">Ask the agent to edit this document.</p>}{messages.map((message, index) => <ChatMessage key={`${index}-${message.role}`} role={message.role} content={message.text} />)}{status === "thinking" && <div className="flex items-center gap-2 text-xs text-muted-foreground"><SpinnerGapIcon className="size-3 animate-spin" />Working on the document…</div>}{continuation && status === "waiting" && <Button variant="outline" size="sm" onClick={() => { const next = continuation; setContinuation(null); void sendMessage("", undefined, next.token) }}>Continue agent work</Button>}{error && <p className="text-xs text-destructive">{error}</p>}</div>
    <ChatInput onSend={sendMessage} onAbort={() => abortRef.current?.abort()} onUploadImage={(file, attachmentId, onProgress) => uploadWithRetry(attachmentId, file, { type: "chat-image", compress: true, onProgress }).then((result) => result.url)} blockSend={status === "thinking" || status === "compiling"} placeholder="Ask for document edits…" userPlan={user?.plan ?? "anonymous"} />
  </div>
  if (embedded) return panel
  return <>{!hideTrigger && <Button variant="outline" size="icon-sm" onClick={() => onOpenChange?.(!open)} aria-label="Open AI agent"><CursorIcon className="size-4" /></Button>}{open && panel}</>
}
