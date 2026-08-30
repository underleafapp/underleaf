import { useCallback, useEffect, useRef, useState } from "react"
import type { Value } from "platejs"
import type { PublishingSettings } from "@/editor/document/schema"
import { Button } from "@/components/ui/button"
import { ChatInput, type InputAttachment } from "@/components/chat-input"
import { SpinnerGapIcon, CursorIcon } from "@phosphor-icons/react"
import { getApiUrl } from "@/lib/api-url"
import { useAuth } from "@/lib/auth"

export interface PlateAgentOperation { type?: string; nodes?: Value; node?: unknown; nodeId?: string; nodeIds?: string[]; beforeId?: string; afterId?: string; title?: string; publishing?: PublishingSettings }

export interface AgentChatProps {
  content?: Value
  title: string
  publishing?: PublishingSettings
  onContentChange?: (content: Value) => void
  onOperation?: (operation: PlateAgentOperation) => void
  onTitleChange: (title: string) => void
  onPublishingChange?: (publishing: PublishingSettings | ((previous: PublishingSettings) => PublishingSettings)) => void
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

export function AgentChat({ content = [], title, publishing = {}, onContentChange, onOperation, onTitleChange, onPublishingChange, open, onOpenChange, hideTrigger = false, embedded = false, sessionId: suppliedSessionId, onSessionIdChange, draftId, onStatusChange, onComplete, active = true }: AgentChatProps) {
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
  const sessionRef = useRef(sessionId); sessionRef.current = sessionId

  const setAgentStatus = useCallback((next: typeof status) => { setStatus(next); onStatusChange?.(next) }, [onStatusChange])
  useEffect(() => { if (suppliedSessionId !== undefined) { setSessionId(suppliedSessionId); sessionRef.current = suppliedSessionId } }, [suppliedSessionId])

  const applyOperation = useCallback((operation: PlateAgentOperation) => {
    if (onOperation) {
      onOperation(operation)
      return
    }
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
      case "setTitle": if (typeof operation.title === "string") onTitleChange(operation.title); break
      case "setPublishing": if (operation.publishing) onPublishingChange?.((previous) => ({ ...previous, ...operation.publishing })); break
    }
    if (next !== current) onContentChange?.(next)
  }, [onContentChange, onOperation, onPublishingChange, onTitleChange])

  const loadSession = useCallback(async (id: string) => {
    const response = await fetch(getApiUrl(`/api/sessions/${id}`), { headers: { "x-user-id": effectiveUserId } })
    if (!response.ok) return
    const data = await response.json() as { messages?: Array<{ role?: string; content?: unknown }>; status?: string }
    const loaded: Message[] = []
    for (const message of data.messages ?? []) {
      const text = typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.filter((part): part is { type: string; text: string } => typeof part === "object" && part !== null && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string").map((part) => part.text).join("") : ""
      if (text && !text.startsWith("SYSTEM")) loaded.push({ role: message.role === "user" ? "user" : "assistant", text })
    }
    setMessages(loaded)
    if (data.status === "waiting") setAgentStatus("waiting")
  }, [effectiveUserId, setAgentStatus])
  useEffect(() => { if (sessionId && active) void loadSession(sessionId) }, [active, loadSession, sessionId])

  const sendMessage = useCallback(async (text: string, attachments?: InputAttachment[], continuationToken?: string) => {
    if (!text.trim() && !attachments?.length && !continuationToken) return
    abortRef.current?.abort()
    const controller = new AbortController(); abortRef.current = controller
    setError(null); setAgentStatus("thinking")
    setMessages((previous) => [...previous, { role: "user", text }])
    const uploaded = []
    try {
      for (const attachment of attachments ?? []) {
        if (attachment.contentType.startsWith("image/") && attachment.preview) uploaded.push({ filename: attachment.filename, url: attachment.preview, contentType: attachment.contentType, text: attachment.text })
      }
      const body = { sessionId: sessionRef.current ?? undefined, draftId, message: continuationToken ? undefined : (text || "Please apply the attached context."), continuationToken, content: contentRef.current, title: titleRef.current, publishing: publishingRef.current, attachments: uploaded, modelPreference: "auto" }
      const response = await fetch(getApiUrl("/api/agent"), { method: "POST", headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId }, body: JSON.stringify(body), signal: controller.signal })
      if (!response.ok) { const data = await response.json().catch(() => ({})) as { error?: string }; throw new Error(data.error || `Agent request failed (${response.status})`) }
      const reader = response.body?.getReader(); if (!reader) throw new Error("Agent stream was unavailable")
      const decoder = new TextDecoder(); let buffer = ""; let assistant = ""
      while (true) {
        const { value, done } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n\n"); buffer = lines.pop() ?? ""
        for (const line of lines) {
          const raw = line.split("\n").find((part) => part.startsWith("data: "))?.slice(6); if (!raw) continue
          const event = JSON.parse(raw) as { type?: string; sessionId?: string; content?: string; operation?: PlateAgentOperation; message?: string; title?: string; publishing?: PublishingSettings; token?: string; reason?: string }
          if (event.sessionId && event.sessionId !== sessionRef.current) { sessionRef.current = event.sessionId; setSessionId(event.sessionId); onSessionIdChange?.(event.sessionId) }
          if (event.type === "text" && event.content) { assistant += event.content; setMessages((previous) => { const last = previous[previous.length - 1]; return last?.role === "assistant" ? [...previous.slice(0, -1), { role: "assistant", text: last.text + event.content }] : [...previous, { role: "assistant", text: event.content! }] }) }
          if (event.type === "operation" && event.operation) applyOperation(event.operation)
          if (event.type === "question") setAgentStatus("waiting")
          if (event.type === "continuation_available" && typeof event.token === "string") setContinuation({ token: event.token, reason: typeof event.reason === "string" ? event.reason : "continue" })
          if (event.type === "compile_request" || event.type === "complete") {
            if (typeof event.title === "string") onTitleChange(event.title)
            if (event.publishing) onPublishingChange?.(event.publishing)
            setAgentStatus("compiling")
            const result = await onComplete?.(event.title ?? titleRef.current, event.publishing ?? publishingRef.current)
            if (result && !result.success) void sendMessage(`SYSTEM: COMPILATION DIAGNOSIS\n${result.error ?? "Compilation failed"}`, undefined)
            else setAgentStatus("idle")
          }
          if (event.type === "error" || event.type === "tool_error") { setError(event.message || "The agent could not apply that edit."); setAgentStatus("idle") }
        }
      }
      if (assistant) setMessages((previous) => previous)
      if (status === "thinking") setAgentStatus("idle")
    } catch (caught) {
      if ((caught as Error).name !== "AbortError") { setError(caught instanceof Error ? caught.message : "The agent request failed"); setAgentStatus("idle") }
    }
  }, [applyOperation, draftId, effectiveUserId, onComplete, onPublishingChange, onSessionIdChange, onTitleChange, setAgentStatus, status])

  const panel = <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">{messages.length === 0 && <p className="text-sm text-muted-foreground">Ask the agent to edit this document.</p>}{messages.map((message, index) => <div key={`${index}-${message.role}`} className={message.role === "user" ? "ml-6 rounded-lg bg-primary/10 p-2.5 text-sm" : "mr-3 rounded-lg bg-background p-2.5 text-sm whitespace-pre-wrap"}>{message.text}</div>)}{status === "thinking" && <div className="flex items-center gap-2 text-xs text-muted-foreground"><SpinnerGapIcon className="size-3 animate-spin" />Working on the document…</div>}{continuation && status === "waiting" && <Button variant="outline" size="sm" onClick={() => { const next = continuation; setContinuation(null); void sendMessage("", undefined, next.token) }}>Continue agent work</Button>}{error && <p className="text-xs text-destructive">{error}</p>}</div>
    <ChatInput onSend={sendMessage} onAbort={() => abortRef.current?.abort()} blockSend={status === "thinking" || status === "compiling"} placeholder="Ask for document edits…" userPlan={user?.plan ?? "anonymous"} />
  </div>
  if (embedded) return panel
  return <>{!hideTrigger && <Button variant="outline" size="icon-sm" onClick={() => onOpenChange?.(!open)} aria-label="Open AI agent"><CursorIcon className="size-4" /></Button>}{open && panel}</>
}
