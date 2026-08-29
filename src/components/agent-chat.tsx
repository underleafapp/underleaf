import { useState, useRef, useEffect, useCallback, useReducer } from "react"
import type { SetStateAction } from "react"
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet"
import { SpinnerGapIcon, SpinnerIcon, PlusIcon, CheckSquareIcon, NotePencilIcon, TrashIcon, ArrowsDownUpIcon, FileTextIcon, SlidersHorizontalIcon, LayoutIcon, CaretDownIcon, ArrowsInIcon, PlayIcon, ArrowCounterClockwiseIcon, SigmaIcon, WarningIcon, ImageIcon, ChartBarHorizontalIcon, QuotesIcon, BookOpenIcon, ListChecksIcon, ListIcon, FolderOpenIcon, CursorIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { TOUR_CHAT_SENT_EVENT } from "@/lib/onboarding"
import { Skeleton } from "@/components/ui/skeleton"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { CompileError } from "@/lib/typst"
import { reportCompileError } from "@/lib/report-compile"

import { TextFlip } from "@/components/text-flip"
import { AnimatePresence, motion } from "motion/react"
import { Marquee, MarqueeContent, MarqueeFade, MarqueeItem } from "@/components/kibo-ui/marquee"
import type { Block } from "@/types/block"
import { defaultPdfOptions } from "@/lib/pdf-options"
import type { PdfOptions } from "@/lib/api"
import type { SessionListItem } from "@/types/session"
import { ChatMessage, ThoughtProcess } from "@/components/chat-message"
import { ChatInput } from "@/components/chat-input"
import { QuestionCard, type QuestionData } from "@/components/question-card"
import { ChangeReview } from "@/components/change-review"
import type { ChangeRecord } from "@/components/change-diff"
import { computeChanges } from "@/lib/diff-utils"
import { toast } from "sonner"
import { useAuth } from "@/lib/auth"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "@/components/ui/message-scroller"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"

import type { ModelId, ReasoningEffort } from "@/types/models"
import { MODEL_REGISTRY } from "@/types/models"
import type { AgentMode } from "@/types/agent"
import { getApiUrl } from "@/lib/api-url"
import { uploadWithRetry } from "@/lib/upload-service"
import {
  AGENT_MAX_RETRIES,
  DEFAULT_RETRY_DELAY_S,
  capRetryDelay,
  isTransientSseError,
  parseRetryAfter,
} from "@/lib/agent-retry"
import { play } from "cuelume"
import { RateLimitDialog } from "@/components/rate-limit-dialog"
import { SignInDialog } from "@/components/sign-in-dialog"
import { isEditingTarget } from "@/lib/is-editing-target"
import { isDesktop } from "@/lib/desktop-env"

type ToolCallName = "setBlocks" | "addBlock" | "insertBlock" | "updateBlock" | "patchBlockContent" | "removeBlock" | "reorderBlocks" | "setTitle" | "setPdfOption" | "setCover" | "selectTemplate" | "compileDocument" | "revertChanges" | "readBlocks" | "showChanges"

// The server remains the source of truth for full history. Keeping only the
// newest entries client-side bounds both React state and the rendered DOM.
const MAX_CLIENT_CHAT_ENTRIES = 300
const MAX_STREAMING_CONTENT = 64_000
const MAX_CLIENT_COMPILE_FIXES = 3
// If no SSE event arrives for this long mid-turn, the request is considered
// dead (server caps every call well below this): abort and tell the user
// instead of leaving them on a permanent "Thinking..." spinner.
const TURN_SILENCE_TIMEOUT_MS = 150_000

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException("Aborted", "AbortError"))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

interface AttachmentData {
  filename: string
  text: string
  preview: string
  contentType: string
}

interface ChatEntry {
  id: string
  type: "message" | "tool_call" | "marker" | "question"
  role?: "user" | "assistant"
  content?: string
  toolName?: ToolCallName
  toolLabel?: string
  isStreaming?: boolean
  args?: Record<string, any>
  reasoning?: string
  attachments?: AttachmentData[]
  question?: QuestionData
}

interface ChatEntriesState {
  entries: ChatEntry[]
  trimmed: boolean
}

function reduceChatEntries(
  state: ChatEntriesState,
  update: SetStateAction<ChatEntry[]>,
): ChatEntriesState {
  const next = typeof update === "function" ? update(state.entries) : update
  if (next.length === 0) return { entries: [], trimmed: false }

  const overflowed = next.length > MAX_CLIENT_CHAT_ENTRIES
  return {
    entries: overflowed ? next.slice(-MAX_CLIENT_CHAT_ENTRIES) : next,
    trimmed: state.trimmed || overflowed,
  }
}

interface RawMessage {
  role?: string
  content?: string | RawMessagePart[]
}

interface RawMessagePart {
  type?: string
  text?: string
  toolName?: string
  toolCallId?: string
  args?: Record<string, unknown>
  input?: Record<string, unknown>
  output?: Record<string, unknown>
  url?: string
  contentType?: string
  filename?: string
  data?: string
}

function isSystemMessage(msg: RawMessage): boolean {
  return typeof msg.content === "string" && msg.content.startsWith("SYSTEM")
}

function isTextPart(part: RawMessagePart): part is RawMessagePart & { type: "text"; text: string } {
  return part.type === "text" && typeof part.text === "string"
}

function isToolCallPart(part: RawMessagePart): part is RawMessagePart & { type: "tool-call"; toolName: string } {
  return part.type === "tool-call" && typeof part.toolName === "string"
}

function isAsUserToolCall(part: RawMessagePart): boolean {
  return isToolCallPart(part) && part.toolName === "askUser"
}

function isCompleteToolCall(part: RawMessagePart): boolean {
  return isToolCallPart(part) && part.toolName === "complete"
}

function reconstructEntries(messages: RawMessage[], nextEntryId: () => string): {
  entries: ChatEntry[]
  firstUserMessage?: string
} {
  const entries: ChatEntry[] = []
  let firstUserMessage: string | undefined

  for (const msg of messages) {
    if (msg.role === "user") {
      const parts = Array.isArray(msg.content) ? msg.content : []
      const content = typeof msg.content === "string"
        ? msg.content
        : parts.filter(isTextPart).map((part) => part.text).join("\n")
      if (isSystemMessage(msg)) {
        if (content.includes("COMPILATION DIAGNOSIS:") || content.includes("COMPILATION RESULT: ERROR")) {
          const cleanText = content.replace(/^SYSTEM:\s*/i, "")
          entries.push({ id: nextEntryId(), type: "message", role: "assistant", content: cleanText })
        }
        continue
      }

      if (!firstUserMessage) firstUserMessage = content
      const attachments = parts
        .filter((part) => (part.type === "image_ref" || part.type === "image_data") && typeof part.filename === "string")
        .map((part) => ({
          filename: part.filename!,
          text: "",
          preview: part.url ?? "",
          contentType: part.contentType ?? "image/*",
        }))
      entries.push({ id: nextEntryId(), type: "message", role: "user", content, attachments: attachments.length > 0 ? attachments : undefined })
    } else if (msg.role === "assistant") {
      const content = msg.content
      if (typeof content === "string" && content) {
        entries.push({ id: nextEntryId(), type: "message", role: "assistant", content })
      } else if (Array.isArray(content)) {
        let accumulatedReasoning = ""
        for (const part of content) {
          if (part.type === "reasoning" && typeof part.text === "string") {
            accumulatedReasoning += part.text
            continue
          }
          const attachReasoning = (reasoning: string) => {
            const r = reasoning || undefined
            accumulatedReasoning = ""
            return r
          }
          if (isTextPart(part)) {
            if (part.text) {
              entries.push({ id: nextEntryId(), type: "message", role: "assistant", content: part.text, reasoning: attachReasoning(accumulatedReasoning) })
            }
          } else if (isToolCallPart(part)) {
            const args = part.args || part.input || {}
            if (isAsUserToolCall(part)) {
              const qText = (args.question as string | undefined) || "Please provide more information."
              const options = Array.isArray(args.options)
                ? (args.options as string[]).filter(o => typeof o === "string" && o.trim())
                : undefined
              const allowCustom = typeof args.allowCustom === "boolean" ? args.allowCustom : true
              entries.push({
                id: nextEntryId(),
                type: "question",
                question: {
                  question: qText,
                  options: options && options.length > 0 ? options : undefined,
                  allowCustom,
                  answered: reconstructAskUserAnswer(messages, msg, part),
                },
                reasoning: attachReasoning(accumulatedReasoning),
              })
              continue
            }
            if (isCompleteToolCall(part)) {
              entries.push({
                id: nextEntryId(),
                type: "tool_call",
                toolName: "compileDocument" as ToolCallName,
                toolLabel: "Compiled document",
                args,
                reasoning: attachReasoning(accumulatedReasoning),
              })
              const msgText = args.message as string | undefined
              if (msgText && msgText !== "Document ready!") {
                entries.push({ id: nextEntryId(), type: "message", role: "assistant", content: msgText })
              }
              continue
            }
            entries.push({
              id: nextEntryId(),
              type: "tool_call",
              toolName: part.toolName as ToolCallName,
              toolLabel: toolLabels[part.toolName as ToolCallName] || part.toolName,
              args,
              reasoning: attachReasoning(accumulatedReasoning),
            })
          }
        }
      }
    }
  }

  return { entries, firstUserMessage }
}

// Look ahead for the tool-result that answers this askUser tool-call. Stored
// sessions carry the injected answer (status "answered"); unanswered questions
// (status "waiting") reconstruct as live so the user can pick.
function reconstructAskUserAnswer(messages: RawMessage[], msg: RawMessage, part: RawMessagePart): string | undefined {
  const msgIndex = messages.indexOf(msg)
  const tcId =
    part.toolCallId ||
    (part as { id?: string }).id ||
    (part.input as Record<string, unknown> | undefined)?.toolCallId ||
    (part.args as Record<string, unknown> | undefined)?.toolCallId

  for (let i = msgIndex + 1; i < messages.length; i++) {
    const candidate = messages[i]
    if (candidate.role !== "tool" || !Array.isArray(candidate.content)) continue
    for (const resultPart of candidate.content) {
      if (!resultPart || typeof resultPart !== "object") continue
      if (resultPart.type !== "tool-result" || resultPart.toolName !== "askUser") continue
      const resTcId = resultPart.toolCallId || (resultPart as { id?: string }).id
      if (tcId && resTcId && resTcId !== tcId) continue
      const value = (resultPart.output as { value?: Record<string, unknown> } | undefined)?.value
      const status = value?.status as string | undefined
      const answer = value?.answer as string | undefined
      if (status === "answered" && typeof answer === "string" && answer) return answer
    }
  }
  return undefined
}

const toolIcons: Record<ToolCallName, typeof CheckSquareIcon> = {
  setBlocks: CheckSquareIcon,
  addBlock: PlusIcon,
  insertBlock: PlusIcon,
  updateBlock: NotePencilIcon,
  patchBlockContent: NotePencilIcon,
  removeBlock: TrashIcon,
  reorderBlocks: ArrowsDownUpIcon,
  setTitle: FileTextIcon,
  setPdfOption: SlidersHorizontalIcon,
  setCover: BookOpenIcon,
  selectTemplate: LayoutIcon,
  compileDocument: PlayIcon,
  revertChanges: ArrowCounterClockwiseIcon,
  readBlocks: FileTextIcon,
  showChanges: ArrowsDownUpIcon,
}

const toolLabels: Record<ToolCallName, string> = {
  setBlocks: "Filled blocks",
  addBlock: "Added block",
  insertBlock: "Inserted block",
  updateBlock: "Updated block",
  patchBlockContent: "Patched block content",
  removeBlock: "Removed block",
  reorderBlocks: "Reordered blocks",
  setTitle: "Set title",
  setPdfOption: "Set PDF option",
  setCover: "Set cover page",
  selectTemplate: "Selected template",
  compileDocument: "Compiled document",
  revertChanges: "Reverted proposed changes",
  readBlocks: "Read Blocks",
  showChanges: "Showed changes",
}

const thinkingPhrases = [
  "Thinking…",
  "Reasoning…",
  "Connecting ideas…",
  "Checking the details…",
  "Shaping a response…",
  "Polishing the result…",
]

function ThinkingIndicator({ play }: { play: boolean }) {
  return (
    <Marker role="status">
      <MarkerIcon>
        <SpinnerIcon className="size-3 animate-spin" />
      </MarkerIcon>
      <MarkerContent className="shimmer min-w-[10ch] whitespace-nowrap">
        <TextFlip
          play={play}
          as={motion.span}
          interval={1.8}
          transition={{ duration: 0.3, ease: "easeInOut" }}
          className="align-baseline"
        >
          {thinkingPhrases.map((phrase) => <span key={phrase}>{phrase}</span>)}
        </TextFlip>
      </MarkerContent>
    </Marker>
  )
}

function ToolCallMarker({ entry, hasBorder }: { entry: ChatEntry; hasBorder: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  const Icon = (entry.toolName && toolIcons[entry.toolName]) || CheckSquareIcon
  const planReasoning = entry.args?.reasoning as string | undefined
  const thoughtReasoning = entry.reasoning

  return (
    <Marker variant={hasBorder ? "border" : "default"} role="status" className="flex flex-col items-start gap-1.5 w-full group/toolmarker">
      <div className="flex items-center gap-2 w-full">
        <MarkerIcon>
          <Icon weight="regular" className="size-3" />
        </MarkerIcon>
        <MarkerContent className="flex-1">
          {entry.toolLabel}
        </MarkerContent>
        {(planReasoning || thoughtReasoning) && (
          <button type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="text-xs text-muted-foreground/70 hover:text-foreground transition-colors ml-auto cursor-pointer focus:outline-none select-none py-0.5 px-1.5 rounded hover:bg-muted"
          >
            {isOpen ? "Hide plan" : "View plan"}
          </button>
        )}
      </div>
      {isOpen && (planReasoning || thoughtReasoning) && (
        <div className="pl-5 pr-2 py-1.5 text-xs text-muted-foreground/80 border-l border-muted-foreground/20 ml-2 animate-in fade-in slide-in-from-top-1 duration-200 w-full flex flex-col gap-2">
          {thoughtReasoning && (
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50 mb-1">Thought process</div>
              <p className="leading-relaxed whitespace-pre-wrap">{thoughtReasoning}</p>
            </div>
          )}
          {planReasoning && (
            <div>
              {thoughtReasoning && <div className="border-t border-muted-foreground/10 my-1" />}
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50 mb-1">Plan</div>
              <p className="italic leading-relaxed whitespace-pre-wrap">{planReasoning}</p>
            </div>
          )}
        </div>
      )}
    </Marker>
  )
}



interface AgentChatProps {
  blocks: Block[]
  title: string
  pdfOptions: PdfOptions
  blockDefaults?: Record<string, Record<string, unknown>>
  onBlocksChange: (blocks: Block[]) => void
  onTitleChange: (title: string) => void
  onPdfOptionsChange: (options: PdfOptions) => void
  template?: string
  onTemplateChange?: (template: string) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideTrigger?: boolean
  embedded?: boolean
  sessionId?: string | null
  onSessionIdChange?: (id: string | null) => void
  draftId?: string
  onStatusChange?: (status: "idle" | "thinking" | "waiting" | "compiling") => void
  onComplete?: (blocks: Block[], title: string, pdfOptions: PdfOptions) => Promise<{ success: boolean; error?: string; sourceMap?: any; diagnostics?: any[] }>
  onAgentAcceptChanges?: () => void
  onAgentRejectChanges?: (blocks: Block[], title: string, pdfOptions: PdfOptions) => void
  active?: boolean
}

export function AgentChat({
  blocks,
  title,
  pdfOptions,
  blockDefaults,
  onBlocksChange,
  onTitleChange,
  onPdfOptionsChange,
  template: _template,
  onTemplateChange: _onTemplateChange,
  open: openProp,
  onOpenChange,
  hideTrigger = false,
  embedded = false,
  sessionId: propsSessionId,
  onSessionIdChange,
  draftId,
  onStatusChange,
  onComplete,
  onAgentAcceptChanges,
  onAgentRejectChanges,
  active = true,
}: AgentChatProps) {
  const { effectiveUserId, user } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const [isOpenInternal, setIsOpenInternal] = useState(false)
  const isOpen = openProp ?? isOpenInternal
  const setIsOpen = onOpenChange ?? setIsOpenInternal
  const [{ entries, trimmed: historyTrimmed }, setEntries] = useReducer(reduceChatEntries, {
    entries: [],
    trimmed: false,
  })
  const [documentVisible, setDocumentVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden",
  )
  const animationsActive = active && documentVisible
  const [status, setStatus] = useState<"idle" | "thinking" | "waiting" | "compiling">("idle")
  const [retryIn, setRetryIn] = useState<number | null>(null)

  useEffect(() => {
    onStatusChange?.(status === "compiling" ? "thinking" : status)
  }, [status, onStatusChange])

  useEffect(() => {
    const handleVisibilityChange = () => setDocumentVisible(document.visibilityState !== "hidden")
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange)
  }, [])
  
  const [internalSessionId, setInternalSessionId] = useState<string | null>(null)
  const sessionId = propsSessionId !== undefined ? propsSessionId : internalSessionId
  const setSessionId = onSessionIdChange ?? setInternalSessionId
  const sessionIdRef = useRef(sessionId)
  const untitledChatCounter = useRef(0)
  const [sessionName, setSessionName] = useState("Untitled Chat 1")
  const [historySessions, setHistorySessions] = useState<SessionListItem[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [isLoadingChat, setIsLoadingChat] = useState(false)
  const loadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const turnWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const continuationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rateLimitDialog, setRateLimitDialog] = useState<{
    open: boolean
    type: "budget" | "model" | "both_models"
    reason?: "high_demand" | "user_limit_free" | "user_limit_premium" | "premium_required"
    retryAfter: number | null
  }>({ open: false, type: "budget", retryAfter: null })
  const [signInOpen, setSignInOpen] = useState(false)
  const [modelName, setModelName] = useState<string>(
    user?.plan === "premium" ? MODEL_REGISTRY["gpt-5.6-luna"].name : user ? "GPT-5.4 Mini" : "Gemini 3.5 Flash Lite"
  )
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(
    user?.plan === "premium" ? "medium" : "none"
  )
  const [agentMode, setAgentMode] = useState<AgentMode>("build")

  useEffect(() => {
    // Keep the reasoning effort within Luna's options when the plan changes.
    if (userPlan === "premium") {
      const valid = MODEL_REGISTRY["gpt-5.6-luna"].reasoningEffortOptions ?? []
      setReasoningEffort((prev) => (valid as string[]).includes(prev) ? prev : "medium")
    }
  }, [userPlan])

  useEffect(() => {
    sessionIdRef.current = sessionId
  }, [sessionId])

  useEffect(() => {
    latestBlocksRef.current = blocks
  }, [blocks])

  useEffect(() => {
    latestTitleRef.current = title
  }, [title])

  useEffect(() => {
    latestPdfOptionsRef.current = pdfOptions
  }, [pdfOptions])

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort()
      }
      if (turnWatchdogRef.current) {
        clearTimeout(turnWatchdogRef.current)
        turnWatchdogRef.current = null
      }
      if (continuationTimerRef.current) {
        clearTimeout(continuationTimerRef.current)
        continuationTimerRef.current = null
      }
    }
  }, [])

  const loadHistory = useCallback(async () => {
    try {
      setIsLoadingHistory(true)
      const res = await fetch(getApiUrl("/api/sessions"), {
        headers: { "x-user-id": effectiveUserId },
        credentials: "include",
      })
      if (res.ok) {
        setHistorySessions(await res.json())
      }
    } catch (err) {
      logger.warn(`[agent-chat] loadHistory failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "agentLoadHistory" })
      toast.error("Failed to load chat history")
    } finally {
      setIsLoadingHistory(false)
    }
  }, [effectiveUserId])

  useEffect(() => {
    if (isOpen || embedded) {
      loadHistory()
    }
  }, [isOpen, embedded, loadHistory])



  useEffect(() => {
    const maxUntitledNum = historySessions.reduce((max, s) => {
      const match = s.title?.match(/^Untitled Chat(?:\s+(\d+))?$/i)
      if (!match) return max
      const num = match[1] ? parseInt(match[1], 10) : 1
      return Math.max(max, num)
    }, 0)
    if (maxUntitledNum > untitledChatCounter.current) {
      untitledChatCounter.current = maxUntitledNum
      if (!sessionId) {
        setSessionName(`Untitled Chat ${maxUntitledNum + 1}`)
      }
    }
  }, [historySessions, sessionId])

  const activeLoadSessionIdRef = useRef<string | null>(null)

  const loadSession = async (id: string) => {
    activeLoadSessionIdRef.current = id
    loadedSessionIdRef.current = id
    setAnimationKey(crypto.randomUUID())
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    wasAbortedRef.current = true
    pendingCompileRef.current = false
    applyPendingChanges([])
    setEntries([])
    setSessionId(id)
    setStatus("idle")

    loadingTimeoutRef.current = setTimeout(() => setIsLoadingChat(true), 300)

    function loaded() {
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current)
        loadingTimeoutRef.current = null
      }
      setIsLoadingChat(false)
    }

    try {
      const sessionUrl = draftId ? `/api/sessions/${id}?draftId=${draftId}` : `/api/sessions/${id}`
      const res = await fetch(getApiUrl(sessionUrl), {
        headers: { "x-user-id": effectiveUserId },
      })
      if (activeLoadSessionIdRef.current !== id) return
      if (res.ok) {
        const data = await res.json()
        const { entries: newEntries } = reconstructEntries(data.messages || [], nextEntryId)
        const recoveredEntries = typeof data.continuationToken === "string" && data.continuationAvailable
          ? [...newEntries, {
              id: nextEntryId(),
              type: "question" as const,
              question: {
                question: "This task has saved partial progress. Continue working from the saved document?",
                options: ["Continue"],
                allowCustom: false,
                continuationToken: data.continuationToken as string,
              },
            }]
          : newEntries
        setEntries(recoveredEntries)
        loaded()
        if (typeof data.title === "string") {
          const truncated = data.title.length > 42 ? data.title.slice(0, 42) + "…" : data.title
          setSessionName(truncated)
        }
        if (data.status === "waiting") {
          setStatus("waiting")
        }
      } else if (res.status === 404) {
        loaded()
        setStatus("idle")
        setEntries([{
          id: nextEntryId(),
          type: "message",
          role: "assistant",
          content: "This chat session is no longer available (it may have been cleaned up)."
        }])
      }
    } catch (err) {
      logger.warn(`[agent-chat] loadSession failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "agentLoadSession" })
      loaded()
    }
  }

  const loadedSessionIdRef = useRef<string | null>(null)
  const isCreatingNewSessionRef = useRef(false)
  const [animationKey, setAnimationKey] = useState(() => crypto.randomUUID())

  useEffect(() => {
    if (sessionId && sessionId !== loadedSessionIdRef.current) {
      loadedSessionIdRef.current = sessionId
      if (isCreatingNewSessionRef.current) {
        isCreatingNewSessionRef.current = false
      } else {
        loadSession(sessionId)
      }
    } else if (!sessionId && loadedSessionIdRef.current) {
      loadedSessionIdRef.current = null
      setEntries([])
      setStatus("idle")
      if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current)
      setIsLoadingChat(false)
    }
  }, [sessionId, loadSession])

  const abortRef = useRef<AbortController | null>(null)
  const generationRef = useRef(0)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const latestBlocksRef = useRef(blocks)
  const latestTitleRef = useRef(title)
  const latestPdfOptionsRef = useRef(pdfOptions)
  const pendingReasoningRef = useRef("")
  const pendingCompileRef = useRef(false)
  const blocksSnapshotRef = useRef<{ blocks: Block[]; title: string; pdfOptions: PdfOptions }>({ blocks: [], title: "", pdfOptions: defaultPdfOptions })
  const [pendingChanges, setPendingChanges] = useState<ChangeRecord[]>([])
  const pendingChangesRef = useRef(pendingChanges)
  const agentTouchedBlockIdsRef = useRef<Set<string>>(new Set())
  const agentRemovedBlockIdsRef = useRef<Set<string>>(new Set())
  const pendingSystemMessageRef = useRef<string | null>(null)
  const wasAbortedRef = useRef(false)
  const turnResolvedRef = useRef(false)
  const compileFixAttemptsRef = useRef(0)
  const onAgentAcceptChangesRef = useRef(onAgentAcceptChanges)
  const onAgentRejectChangesRef = useRef(onAgentRejectChanges)

  useEffect(() => { onAgentAcceptChangesRef.current = onAgentAcceptChanges }, [onAgentAcceptChanges])
  useEffect(() => { onAgentRejectChangesRef.current = onAgentRejectChanges }, [onAgentRejectChanges])

  function deepCloneBlock(b: Block): Block {
    const file = (b.data as any)?.file
    const preview = (b.data as any)?.preview
    const clonedData = structuredClone(b.data) as Record<string, unknown>
    if (file) clonedData.file = file
    if (preview) clonedData.preview = preview
    return {
      ...b,
      data: clonedData,
    }
  }

  useEffect(() => {
    pendingChangesRef.current = pendingChanges
  }, [pendingChanges])

  const applyPendingChanges = (changes: ChangeRecord[]) => {
    pendingChangesRef.current = changes
    setPendingChanges(changes)
  }

  const handleAbort = () => {
    wasAbortedRef.current = true
    if (continuationTimerRef.current) {
      clearTimeout(continuationTimerRef.current)
      continuationTimerRef.current = null
    }
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    setStatus("idle")
    pendingCompileRef.current = false
    setEntries((prev) => {
      const updated = [...prev]
      const last = updated[updated.length - 1]
      if (last?.type === "message" && last.isStreaming) {
        updated[updated.length - 1] = { ...last, isStreaming: false }
      }
      return updated
    })
  }

  const newChat = () => {
    if (continuationTimerRef.current) {
      clearTimeout(continuationTimerRef.current)
      continuationTimerRef.current = null
    }
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
    wasAbortedRef.current = true
    pendingCompileRef.current = false
    applyPendingChanges([])
    setEntries([])
    setSessionId(null)
    setStatus("idle")
    setAgentMode("build")
    pendingSystemMessageRef.current = null
    untitledChatCounter.current += 1
    setSessionName(`Untitled Chat ${untitledChatCounter.current + 1}`)
    setAnimationKey(crypto.randomUUID())
  }

  const entryCounter = useRef(0)
  function nextEntryId(): string {
    entryCounter.current += 1
    return `${crypto.randomUUID()}-${entryCounter.current}`
  }

  const applyAgentBlocks = (newBlocks: Block[]) => {
    const prevBlocks = latestBlocksRef.current

    // 1. Separate previous image blocks that have valid files
    const prevImageBlocks = prevBlocks.filter(
      b => b.type === "image" && b.data && ((b.data as any).file instanceof File || (b.data as any).file instanceof Blob)
    )

    // Keep track of which previous image blocks have been matched/used
    const matchedPrevIds = new Set<string>()

    // First pass: match by ID
    const firstPassBlocks = newBlocks.map((b) => {
      const previous = prevBlocks.find((candidate) => candidate.id === b.id)
      // The server intentionally receives a JSON-safe Block projection, so
      // the private lossless Plate payload is not guaranteed to survive the
      // round trip. Reattach the exact local node by stable id before applying
      // the agent result; blocksToPlateNodes can then patch only the fields
      // the agent actually changed.
      const withOriginal = previous?.data && !(b.data as any)?.__plateNode
        ? {
            ...b,
            data: { ...(b.data as any), __plateNode: (previous.data as any).__plateNode },
          } as Block
        : b
      b = withOriginal
      if (b.type === "image") {
        const hasValidFile = b.data && (
          (b.data as any).file instanceof File ||
          (b.data as any).file instanceof Blob
        )
        if (!hasValidFile) {
          // Find matching previous block by ID
          const prev = prevImageBlocks.find(p => p.id === b.id)
          if (prev) {
            matchedPrevIds.add(prev.id)
            return {
              ...b,
              data: {
                ...b.data,
                file: (prev.data as any).file,
                preview: (prev.data as any).preview,
              },
            } as Block
          }
        } else {
          // If it already has a valid file, we consider that previous block ID (if any) as matched
          const prev = prevImageBlocks.find(p => p.id === b.id)
          if (prev) {
            matchedPrevIds.add(prev.id)
          }
        }
      }
      return b
    })

    // Second pass: any remaining image blocks without valid files get null/empty
    // (position-based fallback removed — it could associate wrong files with wrong blocks
    //  when the agent reorders blocks)
    const mergedBlocks = firstPassBlocks.map((b) => {
      if (b.type === "image") {
        const hasValidFile = b.data && (
          (b.data as any).file instanceof File ||
          (b.data as any).file instanceof Blob
        )
        if (!hasValidFile && b.data) {
          return {
            ...b,
            data: {
              ...b.data,
              file: null,
              preview: "",
            },
          } as Block
        }
      }
      return b
    })

    const newIds = new Set(mergedBlocks.map(b => b.id))

    for (const b of mergedBlocks) {
      agentTouchedBlockIdsRef.current.add(b.id)
    }

    for (const b of prevBlocks) {
      if (!newIds.has(b.id)) {
        agentRemovedBlockIdsRef.current.add(b.id)
      }
    }

    for (const id of newIds) {
      agentRemovedBlockIdsRef.current.delete(id)
    }

    onBlocksChange(mergedBlocks)
    latestBlocksRef.current = mergedBlocks
  }

  const sendCompileDiagnosis = (message: string) => {
    if (compileFixAttemptsRef.current >= MAX_CLIENT_COMPILE_FIXES) {
      setStatus("idle")
      toast.error("The agent couldn't fix the compilation errors automatically. Edit the document manually and recompile.")
      return
    }
    compileFixAttemptsRef.current += 1
    sendMessage(message, true, true)
  }

  const sendMessage = 
    (text: string, isSystemSilent = false, preserveSnapshot = false, attachments?: AttachmentData[], continuationToken?: string) => {
      const isAutoContinuation = typeof continuationToken === "string" && continuationToken.length > 0
      const requestMode: AgentMode = isAutoContinuation || isSystemSilent ? "build" : agentMode
      if (!text.trim() && !isAutoContinuation) return
      if (isAutoContinuation) wasAbortedRef.current = false

      if (!isAutoContinuation && continuationTimerRef.current) {
        clearTimeout(continuationTimerRef.current)
        continuationTimerRef.current = null
      }

      if (userPlan === "anonymous" && !isSystemSilent) {
        setSignInOpen(true)
        return
      }

      if (!isSystemSilent) {
        Analytics.chatMessageSent(text.length, requestMode)
        window.dispatchEvent(new Event(TOUR_CHAT_SENT_EVENT))
      }

      if (!isSystemSilent) {
        // A fresh manual request resets the autonomous compile-fix budget
        compileFixAttemptsRef.current = 0
      }

      if (!sessionId && !isAutoContinuation) {
        isCreatingNewSessionRef.current = true
        const truncated = text.length > 42 ? text.slice(0, 42) + "…" : text
        setSessionName(truncated)
      }

      queueRef.current = queueRef.current.then(async () => {
        const gen = ++generationRef.current
        const abortedBeforeTurn = wasAbortedRef.current
        wasAbortedRef.current = false
        turnResolvedRef.current = false

        if (isSystemSilent && abortedBeforeTurn) return

        const userEntry: ChatEntry = {
          id: nextEntryId(),
          type: "message",
          role: "user",
          content: text,
          attachments,
        }
      if (!isSystemSilent) {
        setEntries((prev) => [...prev, userEntry])
      }
      pendingReasoningRef.current = ""
      setStatus("thinking")
      if (!preserveSnapshot) {
        // If user sends a prompt starting with rejection words, revert changes instead of auto-accepting
        if (pendingChangesRef.current.length > 0) {
          const isRejection = /^\s*(no|undo|revert|stop|cancel|wrong|bad|dont|don't|fix|reject)\b/i.test(text)
          if (isRejection && blocksSnapshotRef.current) {
            onAgentRejectChangesRef.current?.(
              blocksSnapshotRef.current.blocks,
              blocksSnapshotRef.current.title,
              blocksSnapshotRef.current.pdfOptions
            )
          } else {
            onAgentAcceptChangesRef.current?.()
          }
        }
        applyPendingChanges([])
        agentTouchedBlockIdsRef.current.clear()
        agentRemovedBlockIdsRef.current.clear()
        blocksSnapshotRef.current = { blocks: latestBlocksRef.current.map(deepCloneBlock), title: latestTitleRef.current, pdfOptions: { ...latestPdfOptionsRef.current } }
      }

        const controller = new AbortController()
        abortRef.current = controller
        let continuationToSchedule: { token: string; reason?: string } | null = null

      const armTurnWatchdog = () => {
        if (turnWatchdogRef.current) clearTimeout(turnWatchdogRef.current)
        turnWatchdogRef.current = setTimeout(() => {
          if (gen !== generationRef.current || turnResolvedRef.current || wasAbortedRef.current) return
          // The server caps every call below this, so prolonged silence means
          // the connection is dead — abort and surface a clear message.
          wasAbortedRef.current = true
          controller.abort()
          setStatus("idle")
          setEntries((prev) => [
            ...prev,
            {
              id: nextEntryId(),
              type: "message",
              role: "assistant",
              content: "The AI didn't respond in time. Please try again.",
            },
          ])
        }, TURN_SILENCE_TIMEOUT_MS)
      }
      armTurnWatchdog()

      // Transient failures (network blips, HTTP 429/5xx, and provider
      // unavailability that surfaces before any SSE event) are retried a
      // bounded number of times with a capped backoff. Once any SSE event
      // has been processed, the agent may have already applied changes to
      // the document, so retrying is no longer safe.
      const waitForRetry = async (delayS: number): Promise<boolean> => {
        const totalMs = delayS * 1000
        const start = Date.now()
        setRetryIn(delayS)
        try {
          while (Date.now() - start < totalMs) {
            const remaining = Math.max(1, Math.ceil((totalMs - (Date.now() - start)) / 1000))
            setRetryIn(remaining)
            await sleepAbortable(1000, controller.signal)
          }
        } catch {
          // Aborted mid-backoff — never retry.
          return false
        } finally {
          setRetryIn(null)
        }
        return gen === generationRef.current && !wasAbortedRef.current && !controller.signal.aborted
      }

      for (let attempt = 0; attempt <= AGENT_MAX_RETRIES; attempt++) {
        // Set to true right before a retry `continue` so the finally block
        // skips its turn-completion bookkeeping during the backoff.
        let willRetry = false
        let eventsInAttempt = 0
        let retryDelayS = DEFAULT_RETRY_DELAY_S

        try {
        const messageToSend = !isSystemSilent && pendingSystemMessageRef.current
          ? `${pendingSystemMessageRef.current}\n\nUser request: ${text}`
          : text

        if (!isSystemSilent) {
          pendingSystemMessageRef.current = null
        }

        const response = await fetch(getApiUrl("/api/agent"), {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            "x-user-id": effectiveUserId,
            "x-user-plan": userPlan,
          },
          body: JSON.stringify(isAutoContinuation
            ? {
                sessionId: sessionIdRef.current,
                draftId,
                continuationToken,
                mode: "build",
                modelPreference: userPlan === "premium" ? "gpt-5.6-luna" : "auto",
                reasoningEffort: userPlan === "premium" ? reasoningEffort : undefined,
              }
            : {
                sessionId,
                draftId,
                message: messageToSend,
                blocks: latestBlocksRef.current,
                title: latestTitleRef.current,
                pdfOptions: latestPdfOptionsRef.current,
                blockDefaults,
                modelPreference: userPlan === "premium" ? "gpt-5.6-luna" : "auto",
                attachments: attachments?.map((attachment) => ({
                  filename: attachment.filename,
                  text: attachment.text,
                  url: attachment.preview,
                  contentType: attachment.contentType,
                })),
                reasoningEffort: userPlan === "premium" ? reasoningEffort : undefined,
                mode: requestMode,
              }),
          signal: controller.signal,
        })

        if (!response.ok) {
          const isTransientStatus = response.status === 429 || response.status >= 500
          if (isTransientStatus && attempt < AGENT_MAX_RETRIES && gen === generationRef.current && !wasAbortedRef.current) {
            const retryAfter = parseRetryAfter(response.headers) ?? (response.status === 429 ? 30 : DEFAULT_RETRY_DELAY_S)
            retryDelayS = capRetryDelay(retryAfter)
            willRetry = true
            if (await waitForRetry(retryDelayS)) {
              continue
            }
            willRetry = false
          }
          if (response.status === 429) {
            setStatus("idle")
            const errBody = await response.json().catch(() => ({})) as Record<string, unknown>
            const retryAfter = typeof errBody.retryAfter === "number" ? errBody.retryAfter : 30
            setRateLimitDialog({ open: true, type: "model", retryAfter })
            return
          }
          if (response.status === 402 || response.status === 403) {
            setStatus("idle")
            const errBody = await response.json().catch(() => ({})) as Record<string, unknown>
            if (errBody.error === "PREMIUM_REQUIRED") {
              setRateLimitDialog({ open: true, type: "budget", reason: "premium_required", retryAfter: null })
              return
            }
            if (response.status === 403 || errBody.error === "ACCOUNT_REQUIRED") {
              setSignInOpen(true)
              return
            }
            const reason = errBody.reason as "high_demand" | "user_limit_free" | "user_limit_premium" | undefined
            setRateLimitDialog({
              open: true,
              type: "budget",
              reason,
              retryAfter: typeof errBody.retryAfter === "number" ? errBody.retryAfter : null,
            })
            return
          }
          if (response.status === 409 && isAutoContinuation) {
            turnResolvedRef.current = true
            setStatus("idle")
            setEntries((prev) => [
              ...prev,
              {
                id: nextEntryId(),
                type: "message",
                role: "assistant",
                content: "This saved continuation is no longer available. Please ask me to continue manually from the current document.",
              },
            ])
            return
          }
          const errBody = await response.json().catch(() => ({}))
          throw new Error(
            (errBody as Record<string, unknown>).error as string ||
              `API error: ${response.status}`,
          )
        }

        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = ""

        streamLoop: while (true) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() || ""

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue
            let data: Record<string, unknown>
            try {
              data = JSON.parse(line.slice(6))
            } catch (err) {
              logger.warn(`[agent-chat] SSE parse failed: ${err instanceof Error ? err.message : String(err)}`)
              captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "agentSseParse" })
              continue
            }

            eventsInAttempt += 1

            if (data.sessionId) {
              sessionIdRef.current = data.sessionId as string
              setSessionId(data.sessionId as string)
            }

            armTurnWatchdog()

            switch (data.type) {
              case "model_info": {
                const model = data.model as string
                if (model) {
                  setModelName(MODEL_REGISTRY[model as ModelId]?.name ?? "Gemini 3.5 Flash Lite")
                }
                break
              }
              case "reasoning": {
                const content = data.content as string
                if (!content) break
                pendingReasoningRef.current += content
                break
              }
              case "plan": {
                const content = data.content as string
                if (!content) break
                const reasoning = pendingReasoningRef.current
                pendingReasoningRef.current = ""
                setEntries((prev) => {
                  const last = prev[prev.length - 1]
                  if (last?.type === "message" && last.role === "assistant") {
                    const updated = [...prev]
                    updated[updated.length - 1] = {
                      ...last,
                      content: (last.content + content).slice(0, MAX_STREAMING_CONTENT),
                      isStreaming: true,
                      reasoning: last.reasoning || reasoning || undefined,
                    }
                    return updated
                  }
                  return [
                    ...prev,
                    {
                      id: nextEntryId(),
                      type: "message",
                      role: "assistant",
                      content: content.slice(0, MAX_STREAMING_CONTENT),
                      isStreaming: true,
                      reasoning: reasoning || undefined,
                    },
                  ]
                })
                break
              }
              case "plan_complete": {
                turnResolvedRef.current = true
                if (data.sessionId) setSessionId(data.sessionId as string)
                setStatus("idle")
                loadHistory()
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return updated
                })
                break
              }
              case "text": {
                const content = data.content as string
                if (!content) break
                if (content.startsWith("SYSTEM ERROR:") || content.startsWith("SYSTEM WARNING:")) {
                  break
                }
                const reasoning = pendingReasoningRef.current
                pendingReasoningRef.current = ""
                setEntries((prev) => {
                  const last = prev[prev.length - 1]
                  if (last?.type === "message" && last.role === "assistant") {
                    const updated = [...prev]
                    updated[updated.length - 1] = {
                      ...last,
                      content: (last.content + content).slice(0, MAX_STREAMING_CONTENT),
                      isStreaming: true,
                      reasoning: last.reasoning || reasoning || undefined,
                    }
                    return updated
                  }
                  return [
                    ...prev,
                    {
                      id: nextEntryId(),
                      type: "message",
                      role: "assistant",
                      content: content.slice(0, MAX_STREAMING_CONTENT),
                      isStreaming: true,
                      reasoning: reasoning || undefined,
                    },
                  ]
                })
                break
              }
              case "tool_call": {
                const name = data.name as string
                if (name === "askUser" || name === "complete") break
                Analytics.agentToolUsed(name)
                const reasoning = pendingReasoningRef.current
                pendingReasoningRef.current = ""
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return [
                    ...updated,
                    {
                      id: nextEntryId(),
                      type: "tool_call",
                      toolName: name as ToolCallName,
                      toolLabel: toolLabels[name as ToolCallName] || name,
                      args: data.args as Record<string, any>,
                      reasoning: reasoning || undefined,
                    },
                  ]
                })
                break
              }
              case "state_update":
                if (data.blocks) applyAgentBlocks(data.blocks as Block[])
                if (typeof data.title === "string") onTitleChange(data.title)
                if (data.pdfOptions) {
                  onPdfOptionsChange(data.pdfOptions as PdfOptions)
                }
                applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                break
              case "question": {
                const q = data.question as string
                const options = Array.isArray(data.options)
                  ? (data.options as string[]).filter(o => typeof o === "string" && o.trim())
                  : undefined
                const allowCustom = typeof data.allowCustom === "boolean" ? data.allowCustom : true
                const reasoning = pendingReasoningRef.current
                pendingReasoningRef.current = ""
                turnResolvedRef.current = true
                setSessionId(data.sessionId as string)
                applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                setStatus("waiting")
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return [
                    ...updated,
                    {
                      id: nextEntryId(),
                      type: "question",
                        question: {
                          question: q,
                          options: options && options.length > 0 ? options : undefined,
                          allowCustom,
                      },
                      reasoning: reasoning || undefined,
                    },
                  ]
                })
                break
              }
              case "continuation_available": {
                const token = data.continuationToken as string | undefined
                if (!token || isAutoContinuation || continuationToSchedule) break
                continuationToSchedule = { token, reason: data.reason as string | undefined }
                turnResolvedRef.current = true
                pendingReasoningRef.current = ""
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return updated
                })
                break
              }
              case "complete": {
                turnResolvedRef.current = true
                if (data.sessionId) setSessionId(data.sessionId as string)
                if (typeof data.sessionTitle === "string") {
                  const truncated = data.sessionTitle.length > 42 ? data.sessionTitle.slice(0, 42) + "…" : data.sessionTitle
                  setSessionName(truncated)
                }
                loadHistory()
                const finalBlocks = (data.blocks as Block[]) || latestBlocksRef.current
                const finalTitle = typeof data.title === "string" ? data.title : latestTitleRef.current
                const finalPdfOptions = (data.pdfOptions as PdfOptions) || latestPdfOptionsRef.current

                let mergedFinalBlocks = finalBlocks
                if (data.blocks) {
                  applyAgentBlocks(finalBlocks)
                  mergedFinalBlocks = latestBlocksRef.current
                } else {
                  mergedFinalBlocks = latestBlocksRef.current
                }
                if (typeof data.title === "string") onTitleChange(finalTitle)
                if (data.pdfOptions) onPdfOptionsChange(finalPdfOptions)

                if (onComplete) {
                  setStatus("compiling")
                  setEntries((prev) => [...prev, {
                    id: nextEntryId(),
                    type: "tool_call",
                    toolName: "compileDocument" as ToolCallName,
                    toolLabel: "Compiled document",
                    args: data.args as Record<string, any>,
                  }])
                  const res = await onComplete(mergedFinalBlocks, finalTitle, finalPdfOptions)
                  if (wasAbortedRef.current) break
                  if (!res.success) {
                    setStatus("thinking")
                    const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
                    const diagnosis = await diagnoseCompilationErrors(
                      mergedFinalBlocks, finalTitle, finalPdfOptions, res.sourceMap, res.diagnostics,
                    )
                    if (diagnosis.nonBlockError) {
                      sendCompileDiagnosis(`SYSTEM: COMPILATION DIAGNOSIS: ${diagnosis.nonBlockError}\n\nPlease fix the issue.`)
                      break
                    }
                    if (diagnosis.culpritCount > 0) {
                      let msg = `SYSTEM: COMPILATION DIAGNOSIS: Found ${diagnosis.culpritCount} culprit block${diagnosis.culpritCount > 1 ? "s" : ""} causing compilation errors.`
                      for (const c of diagnosis.culprits) {
                        msg += `\n\n- Block "${c.blockName || c.blockType}" (id: ${c.blockId}, type: ${c.blockType}): ${c.error}`
                      }
                      msg += `\n\nFix these blocks with updateBlock, then call complete().`
                      sendCompileDiagnosis(msg)
                    }
                    break
                  }
                }

                applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                setStatus("idle")
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return updated
                })
                if (data.message) {
                  const msg = data.message as string
                  if (msg !== "Document ready!") {
                    setEntries((prev) => [
                      ...prev,
                      {
                        id: nextEntryId(),
                        type: "message",
                        role: "assistant",
                        content: msg,
                      },
                    ])
                  }
                }
                play("success")
                break
              }
              case "tool_error": {
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return updated
                })
                break
              }
              case "compile_request": {
                setSessionId(data.sessionId as string)
                if (data.blocks) applyAgentBlocks(data.blocks as Block[])
                if (typeof data.title === "string") onTitleChange(data.title)
                if (data.pdfOptions) onPdfOptionsChange(data.pdfOptions as PdfOptions)
                pendingCompileRef.current = true
                setStatus("compiling")
                setEntries((prev) => {
                  const updated = [...prev]
                  const last = updated[updated.length - 1]
                  if (last?.type === "message" && last.isStreaming) {
                    updated[updated.length - 1] = { ...last, isStreaming: false }
                  }
                  return [...updated, {
                    id: nextEntryId(),
                    type: "tool_call",
                    toolName: "compileDocument" as ToolCallName,
                    toolLabel: "Compiled document",
                    args: data.args as Record<string, any>,
                  }]
                })
                break
              }
              case "error": {
                const errMsg = data.message as string
                const isBothRateLimited = errMsg === "BOTH_MODELS_RATE_LIMITED"
                const isUnavailable = errMsg === "MODEL_UNAVAILABLE"
                const isTimeout = errMsg === "MODEL_TIMEOUT"
                const isRateLimited = errMsg === "MODEL_RATE_LIMITED" ||
                                      errMsg === "RATE_LIMIT_EXCEEDED" ||
                                      errMsg.toLowerCase().includes("rate limit") ||
                                      errMsg.toLowerCase().includes("rate_limit") ||
                                      errMsg.toLowerCase().includes("ratelimit") ||
                                      errMsg.includes("429")

                // A transient provider error as the very first SSE event
                // means nothing has been applied to the document yet — safe
                // to retry. Any other event ordering may have mutated state,
                // so those keep the manual retry path below.
                if (!isAutoContinuation && isTransientSseError(errMsg) && eventsInAttempt === 1 && attempt < AGENT_MAX_RETRIES && gen === generationRef.current && !wasAbortedRef.current) {
                  const retryAfter = typeof data.retryAfter === "number" ? data.retryAfter : (isTimeout ? 30 : 15)
                  retryDelayS = capRetryDelay(retryAfter)
                  willRetry = true
                  break streamLoop
                }

                turnResolvedRef.current = true

                if (isBothRateLimited || isRateLimited) {
                  applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                  setStatus("idle")
                  setRateLimitDialog({
                    open: true,
                    type: isBothRateLimited ? "both_models" : "model",
                    retryAfter: (data.retryAfter as number) ?? 30,
                  })
                  break
                }

                pendingReasoningRef.current = ""

                if (isUnavailable) {
                  setStatus("idle")
                  setEntries((prev) => [
                    ...prev,
                    {
                      id: nextEntryId(),
                      type: "message",
                      role: "assistant",
                      content: "The AI is temporarily overloaded. Please try again in a moment.",
                    },
                  ])
                  break
                }

                if (errMsg === "MODEL_TIMEOUT") {
                  setStatus("idle")
                  setEntries((prev) => [
                    ...prev,
                    {
                      id: nextEntryId(),
                      type: "message",
                      role: "assistant",
                      content: "The AI took too long to respond. Please try again in a moment.",
                    },
                  ])
                  break
                }

                setEntries((prev) => [
                  ...prev,
                  {
                    id: nextEntryId(),
                    type: "message",
                    role: "assistant",
                    content: `Error: ${errMsg}`,
                  },
                ])
                setStatus("idle")
                break
              }
              case "persistence_error": {
                turnResolvedRef.current = true
                setStatus("idle")
                applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                setEntries((prev) => [
                  ...prev,
                  {
                    id: nextEntryId(),
                    type: "message",
                    role: "assistant",
                    content: typeof data.message === "string"
                      ? data.message
                      : "I couldn’t confirm that the latest agent progress was saved. Please try again manually.",
                  },
                ])
                break
              }
              case "heartbeat":
                break
              default: {
                if (import.meta.env.DEV) {
                  console.warn("[agent-chat] unrecognized SSE event type:", data.type, data)
                }
                break
              }
            }
          }
        }

        if (willRetry) {
          if (await waitForRetry(retryDelayS)) {
            turnResolvedRef.current = false
            continue
          }
          // Aborted or stale generation during backoff — fall through so the
          // normal turn-completion bookkeeping runs (turnResolvedRef is set).
          willRetry = false
        }
        } catch (err: unknown) {
        if (!isAutoContinuation && err instanceof TypeError && eventsInAttempt === 0 && attempt < AGENT_MAX_RETRIES && gen === generationRef.current && !wasAbortedRef.current) {
          // Network failure before any SSE event — retry the whole request.
          willRetry = true
          if (await waitForRetry(DEFAULT_RETRY_DELAY_S)) {
            continue
          }
          willRetry = false
        }
        if (
          err instanceof Error &&
          err.name !== "AbortError" &&
          gen === generationRef.current
        ) {
          if (!navigator.onLine) {
            Analytics.offlineDetected()
            toast.error("You are offline. Please check your internet connection.")
            setEntries((prev) => [
              ...prev,
              {
                id: nextEntryId(),
                type: "message",
                role: "assistant",
                content: "You appear to be offline. Please check your internet connection and try again.",
              },
            ])
          } else if (err.message === "BOTH_MODELS_RATE_LIMITED") {
            turnResolvedRef.current = true
            Analytics.rateLimited("both_models")
            applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
            setRateLimitDialog({ open: true, type: "both_models", retryAfter: 30 })
            setStatus("idle")
          } else if (err.message === "MODEL_RATE_LIMITED" || err.message === "RATE_LIMIT_EXCEEDED" || err.message.includes("429") || err.message.includes("Rate limit")) {
            turnResolvedRef.current = true
            Analytics.rateLimited("model")
            applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
            setRateLimitDialog({ open: true, type: "model", retryAfter: 30 })
            setStatus("idle")
          } else if (err.message === "MODEL_UNAVAILABLE") {
            turnResolvedRef.current = true
            setStatus("idle")
            setEntries((prev) => [
              ...prev,
              {
                id: nextEntryId(),
                type: "message",
                role: "assistant",
                content: "The AI is temporarily overloaded. Please try again in a moment.",
              },
            ])
          } else {
            setEntries((prev) => [
              ...prev,
              {
                id: nextEntryId(),
                type: "message",
                role: "assistant",
                content: `Connection error: ${err.message}`,
              },
            ])
          }
        }
      } finally {
        if (turnWatchdogRef.current) {
          clearTimeout(turnWatchdogRef.current)
          turnWatchdogRef.current = null
        }
        if (gen === generationRef.current && !wasAbortedRef.current && !willRetry) {
          if (pendingCompileRef.current) {
            setStatus("compiling")
          } else {
            setStatus((s) => (s === "thinking" ? "idle" : s))
          }
          setEntries((prev) => {
            const updated = [...prev]
            const last = updated[updated.length - 1]
            if (last?.type === "message" && last.isStreaming) {
              updated[updated.length - 1] = { ...last, isStreaming: false }
            }
            return updated
          })
          loadHistory()
        }
      }

      // Reaching here means the attempt finished without initiating a retry
      // (a `continue` inside the try/catch skips this point), so the turn is
      // over — stop the attempt loop.
      if (!willRetry) break
      }

      // Handle pending compilation request autonomously
      if (gen === generationRef.current && pendingCompileRef.current && !wasAbortedRef.current) {
        pendingCompileRef.current = false
        try {
          let compileSuccess = false
          let compileErr = ""
          if (onComplete) {
            const res = await onComplete(
              latestBlocksRef.current,
              latestTitleRef.current,
              latestPdfOptionsRef.current,
            )
            if (wasAbortedRef.current) return
            compileSuccess = res.success
            compileErr = res.error || "Compilation failed"
          } else {
            const { submitCompile } = await import("@/lib/api")
            await submitCompile(
              latestTitleRef.current,
              latestBlocksRef.current,
              latestPdfOptionsRef.current,
            )
            if (wasAbortedRef.current) return
            compileSuccess = true
          }
          // Show diff of agent's changes
          applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          if (compileSuccess) {
            sendMessage(`SYSTEM: COMPILATION RESULT: SUCCESS\nThe document compiled successfully with no errors.`, true, true)
          } else {
            sendMessage(`SYSTEM: COMPILATION RESULT: ERROR\n${compileErr}`, true, true)
          }
        } catch (err: unknown) {
          if (wasAbortedRef.current) return
          const errorMessage = err instanceof Error ? err.message : "Unknown compilation error"
          let fullError = errorMessage
          if (err instanceof CompileError) {
            reportCompileError(err)
            fullError = err.details || errorMessage
          }
          // Show diff even on compilation error
          applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          sendMessage(`SYSTEM: COMPILATION RESULT: ERROR\n${fullError}`, true, true)
        }
      } else if (
        gen === generationRef.current &&
        !wasAbortedRef.current &&
        !turnResolvedRef.current &&
        !text.startsWith("SYSTEM") &&
        onComplete
      ) {
        // Auto-compile after agent turn if changes were made
        const currentPending = pendingChangesRef.current
        if (currentPending.length > 0) {
          setStatus("compiling")
          const result = await onComplete(
            latestBlocksRef.current,
            latestTitleRef.current,
            latestPdfOptionsRef.current,
          )
          if (wasAbortedRef.current) return
          applyPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          const msg = result.success
            ? `SYSTEM: COMPILATION RESULT: SUCCESS\nThe document compiled successfully with no errors.`
            : `SYSTEM: COMPILATION RESULT: ERROR\n${result.error ?? "Compilation failed"}`
          sendMessage(msg, true, true)
        }
      }

      if (continuationToSchedule && gen === generationRef.current && !wasAbortedRef.current) {
        const { token } = continuationToSchedule
        if (continuationTimerRef.current) clearTimeout(continuationTimerRef.current)
        continuationTimerRef.current = setTimeout(() => {
          continuationTimerRef.current = null
          if (gen !== generationRef.current || wasAbortedRef.current) return
          sendMessage("", true, true, undefined, token)
        }, 250)
      }
      }).catch((err: unknown) => logger.error("Agent chat promise failed", { error: err instanceof Error ? err.message : String(err) }))
    }

  const handleAcceptChanges = () => {
    Analytics.agentChangesAccepted(pendingChanges.length)
    blocksSnapshotRef.current = {
      blocks: latestBlocksRef.current.map(deepCloneBlock),
      title: latestTitleRef.current,
      pdfOptions: { ...latestPdfOptionsRef.current },
    }
    applyPendingChanges([])
    onAgentAcceptChanges?.()
  }

  const handleRejectChanges = () => {
    const rejectedCount = agentTouchedBlockIdsRef.current.size + agentRemovedBlockIdsRef.current.size
    Analytics.agentChangesRejected(rejectedCount)
    const snap = blocksSnapshotRef.current
    const touched = agentTouchedBlockIdsRef.current
    const removed = agentRemovedBlockIdsRef.current
    const currentBlocks = latestBlocksRef.current
    const snapMap = new Map(snap.blocks.map(b => [b.id, b]))
    const currentMap = new Map(currentBlocks.map(b => [b.id, b]))

    const result: Block[] = []

    for (const [id, snapBlock] of snapMap) {
      if (touched.has(id)) {
        // Agent modified this block — restore the pre-agent version
        result.push(deepCloneBlock(snapBlock))
      } else if (removed.has(id)) {
        // Agent deleted this block — restore it from the snapshot
        result.push(deepCloneBlock(snapBlock))
      } else if (currentMap.has(id)) {
        // Agent didn't touch it — keep whatever is current (user may have edited it)
        result.push(currentMap.get(id)!)
      }
    }

    for (const [id, currentBlock] of currentMap) {
      if (!snapMap.has(id) && !touched.has(id)) {
        result.push(currentBlock)
      }
    }

    onBlocksChange(result)
    onTitleChange(snap.title)
    onPdfOptionsChange(snap.pdfOptions)
    applyPendingChanges([])
    onAgentRejectChanges?.(result, snap.title, snap.pdfOptions)

    // Sync reverted state to the server session so reloading won't load rejected blocks
    if (sessionId) {
      fetch(getApiUrl(`/api/sessions/${sessionId}${draftId ? `?draftId=${draftId}` : ""}`), {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": effectiveUserId,
          "x-user-plan": userPlan,
        },
        body: JSON.stringify({
          blocks: result,
          title: snap.title,
          pdfOptions: snap.pdfOptions,
          status: "complete",
        }),
      }).then(() => loadHistory()).catch((err) => {
        logger.warn(`[agent-chat] completeSession failed: ${err instanceof Error ? err.message : String(err)}`)
        loadHistory()
      })
    } else {
      loadHistory()
    }

    // Stage the rejection feedback locally and defer notifying the agent until the user's next request
    pendingSystemMessageRef.current = "SYSTEM: USER REJECTED CHANGES. The user did not accept the proposed changes and they have been reverted. Please try a different approach."

    setEntries((prev) => [
      ...prev,
      {
        id: nextEntryId(),
        type: "tool_call",
        toolName: "revertChanges" as ToolCallName,
        toolLabel: "Reverted proposed changes",
      }
    ])
  }

  useEffect(() => {
    if (pendingChanges.length === 0) return

    const handler = (e: KeyboardEvent) => {
      if (isEditingTarget(e.target)) return

      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      const isWeb = !isDesktop()
      if (!isCmdOrCtrl && !isWeb) return
      if (status !== "idle" && status !== "waiting") return
      switch (e.key.toLowerCase()) {
        case "y":
          e.preventDefault()
          e.stopPropagation()
          handleAcceptChanges()
          break
        case "z":
          if (!e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            handleRejectChanges()
          }
          break
      }
    }

    window.addEventListener("keydown", handler, { capture: true })
    return () => window.removeEventListener("keydown", handler, { capture: true })
  }, [pendingChanges, handleAcceptChanges, handleRejectChanges, status])



  const chatContent = (
    <>
      {!embedded && (
        <div className="flex items-center justify-between p-3 border-b shrink-0">
          <div className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex items-center gap-1 hover:bg-muted p-1 rounded-md transition-colors font-medium text-sm max-w-[200px] min-w-0">
                <span className="truncate min-w-0">{sessionName}</span>
                <CaretDownIcon className="size-3 text-muted-foreground shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56 max-h-[300px] overflow-y-auto">
                {!user ? (
                  <div className="p-2 text-xs text-muted-foreground text-center">Sign in to view chat history</div>
                ) : isLoadingHistory ? (
                  <div className="p-2 text-xs text-muted-foreground text-center">Loading...</div>
                ) : historySessions.length === 0 ? (
                  <div className="p-2 text-xs text-muted-foreground text-center">No history found</div>
                ) : (
                  historySessions.map(s => (
                    <DropdownMenuItem key={s.id} onClick={() => setSessionId(s.id)} className="flex flex-col items-start gap-0.5 py-2 min-w-0">
                      <span className="truncate text-sm max-w-full min-w-0">{s.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {s.updatedAt ? new Date(s.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Unknown date"}
                      </span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="flex items-center gap-1">
            <button type="button"
              onClick={newChat}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
              title="New chat"
            >
              <PlusIcon weight="regular" className="size-4" />
            </button>
            <button type="button"
              onClick={() => setIsOpen(false)}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
              title="Minimize"
            >
              <ArrowsInIcon className="size-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="flex-1 min-h-0 bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
          <MessageScrollerViewport>
            <MessageScrollerContent
              aria-busy={status === "thinking" || undefined}
              className={cn("bg-muted px-4 pb-4 dark:bg-card mac:bg-transparent mac:dark:bg-transparent", entries.length > 0 && "pt-12")}
            >
              <AnimatePresence>
              <motion.div
                key={animationKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col gap-6"
              >
              {entries.length === 0 && (
                isLoadingChat ? (
                  <div className="space-y-6 pt-8 px-2 max-w-full">
                    <div className="flex justify-end">
                      <Skeleton className="h-9 rounded-2xl w-48 bg-primary/10" />
                    </div>
                    <div className="space-y-2.5 max-w-[85%]">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-1/2" />
                    </div>
                    <div className="flex justify-end pt-2">
                      <Skeleton className="h-9 rounded-2xl w-60 bg-primary/10" />
                    </div>
                    <div className="space-y-2.5 max-w-[85%]">
                      <Skeleton className="h-4 w-5/6" />
                      <Skeleton className="h-4 w-2/3" />
                    </div>
                  </div>
                ) : (
                <div className="flex flex-col items-center justify-center text-center py-8 px-6 min-h-[260px] mt-24">
                  <CursorIcon className="size-8 mb-3 opacity-50" />
                  <p className="text-sm font-medium text-foreground mb-3">
                    What can I help you with?
                  </p>
                  <div className="text-xs text-muted-foreground h-5">
                    <TextFlip
                      play={animationsActive}
                      as={motion.span}
                      interval={3}
                      transition={{ duration: 0.25, ease: "easeInOut" }}
                    >
                      <span>Be specific about what you need</span>
                      <span>Include examples for accuracy</span>
                      <span>Describe the tone and format</span>
                      <span>Break complex requests into steps</span>
                      <span>Mention your audience or purpose</span>
                    </TextFlip>
                  </div>

                  <Marquee className="mt-5">
                    <MarqueeFade side="left" />
                    <MarqueeContent speed={40} play={animationsActive}>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Create a cover page with title 'My Document'")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <LayoutIcon className="size-3" />
                          Create a cover page
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a code block with Python")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <NotePencilIcon className="size-3" />
                          Add a code block
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Insert a table with 3 columns and 4 rows")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <FileTextIcon className="size-3" />
                          Insert a table
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Write a report about climate change with sections")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <FileTextIcon className="size-3" />
                          Write a full document
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a math equation")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <SigmaIcon className="size-3" />
                          Add math
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a callout with a warning")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <WarningIcon className="size-3" />
                          Add a callout
                        </button>
                      </MarqueeItem>
                    </MarqueeContent>
                    <MarqueeFade side="right" />
                  </Marquee>
                  <Marquee className="mt-2.5">
                    <MarqueeFade side="right" />
                    <MarqueeContent speed={40} direction="right" play={animationsActive}>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add an image with a caption")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ImageIcon className="size-3" />
                          Add an image
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Create a bar chart showing sales data")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ChartBarHorizontalIcon className="size-3" />
                          Create a chart
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a blockquote with a citation")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <QuotesIcon className="size-3" />
                          Add a blockquote
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a definition card for a key term")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <BookOpenIcon className="size-3" />
                          Add a definition
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add a problem set with 5 questions")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ListChecksIcon className="size-3" />
                          Add a problem set
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Insert a table of contents")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ListIcon className="size-3" />
                          Add table of contents
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button type="button"
                          onClick={() => sendMessage("Add an appendix with supporting data")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <FolderOpenIcon className="size-3" />
                          Add an appendix
                        </button>
                      </MarqueeItem>
                    </MarqueeContent>
                    <MarqueeFade side="left" />
                  </Marquee>
                </div>
              )
            )}

              {historyTrimmed && (
                <div className="px-2 py-2 text-center text-xs text-muted-foreground border border-dashed border-border/60 rounded-lg mx-4">
                  Showing the most recent {MAX_CLIENT_CHAT_ENTRIES} messages. Start a new chat to revisit the full conversation.
                </div>
              )}
              {entries.map((entry, index) => {
                if (entry.type === "tool_call") {
                  const nextEntry = entries[index + 1]
                  const hasBorder = nextEntry?.type !== "tool_call"
                  return (
                    <MessageScrollerItem
                      key={entry.id}
                      messageId={entry.id}
                    >
                      <ToolCallMarker entry={entry} hasBorder={hasBorder} />
                    </MessageScrollerItem>
                  )
                }

                if (entry.type === "message" && entry.role) {
                  const isUser = entry.role === "user"
                  return (
                    <MessageScrollerItem
                      key={entry.id}
                      messageId={entry.id}
                      scrollAnchor={isUser || entry.isStreaming}
                    >
                      <ChatMessage
                        role={entry.role}
                        content={entry.content || ""}
                        reasoning={entry.reasoning}
                        isStreaming={entry.isStreaming}
                        attachments={entry.attachments}
                      />
                    </MessageScrollerItem>
                  )
                }

                if (entry.type === "question" && entry.question) {
                  return (
                    <MessageScrollerItem key={entry.id} messageId={entry.id} scrollAnchor={!entry.question?.answered}>
                      <div className="w-full max-w-[85%]">
                        {entry.reasoning && <ThoughtProcess reasoning={entry.reasoning} />}
                        <QuestionCard
                          {...entry.question}
                          disabled={status !== "waiting"}
                        onAnswer={(value) => {
                          setEntries((prev) =>
                            prev.map((e) =>
                              e.id === entry.id && e.type === "question" && e.question
                                ? { ...e, question: { ...e.question, answered: value } }
                                : e
                            )
                          )
                          if (entry.question?.continuationToken) {
                            sendMessage("", true, true, undefined, entry.question.continuationToken)
                          } else {
                            sendMessage(value)
                          }
                        }}
                      />
                      </div>
                    </MessageScrollerItem>
                  )
                }

                return null
              })}

              {status === "thinking" && (
                <MessageScrollerItem messageId="thinking-indicator">
                  <ThinkingIndicator play={animationsActive} />
                </MessageScrollerItem>
              )}
              {status === "compiling" && (
                <MessageScrollerItem messageId="compiling-indicator">
                  <ThinkingIndicator play={animationsActive} />
                </MessageScrollerItem>
              )}

              {pendingChanges.length > 0 && (status === "idle" || status === "waiting") && (
                <MessageScrollerItem messageId="change-review" scrollAnchor>
                  <ChangeReview
                    changes={pendingChanges}
                    onAcceptAll={handleAcceptChanges}
                    onRejectAll={handleRejectChanges}
                  />
                </MessageScrollerItem>
              )}

              </motion.div>
              </AnimatePresence>

            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      </div>

      <div className="flex flex-col shrink-0" data-tour="agent-input">
        {retryIn != null && (
          <p className="mx-4 mb-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <SpinnerGapIcon className="size-3 animate-spin" />
            Retrying in {retryIn}s…
          </p>
        )}
        <ChatInput
          onSend={(text, inputAttachments) => {
            const atts = inputAttachments?.map((a) => ({
              filename: a.filename,
              text: a.text,
              preview: a.preview,
              contentType: a.contentType,
            }))
            sendMessage(text, false, false, atts)
          }}
          onAbort={status === "thinking" ? handleAbort : undefined}
          blockSend={status !== "idle" && status !== "waiting"}
          placeholder="Paste document or ask for edits..."
          modelName={modelName}
          reasoningEffort={reasoningEffort}
          onReasoningEffortChange={setReasoningEffort}
          mode={agentMode}
          onModeChange={(mode) => {
            setAgentMode(mode)
            Analytics.agentModeChanged(mode)
          }}
          modeDisabled={status !== "idle" && status !== "waiting"}
          userPlan={userPlan}
          onAuthRequired={() => {
            setSignInOpen(true)
          }}
          onUploadImage={async (file, attachmentId, onProgress) => {
            const result = await uploadWithRetry(attachmentId, file, { type: "chat-image", compress: true, onProgress })
            return result.url
          }}
        />
      </div>
    </>
  )

  return (
    <>
      {!hideTrigger && !embedded && (
        <Button
          variant="outline"
          size="icon-sm"
          onClick={() => setIsOpen(!isOpen)}
          className={cn(isOpen && "bg-accent")}
          title="AI Document Agent"
        >
          {status === "thinking" ? (
            <SpinnerGapIcon className="size-4 animate-spin" />
          ) : (
            <CursorIcon className="size-4" />
          )}
        </Button>
      )}

      {embedded ? (
        <div className="flex flex-col flex-1 min-h-0">
          {chatContent}
        </div>
      ) : (
        <Sheet open={isOpen} onOpenChange={setIsOpen}>
          <SheetContent side="bottom" className="h-[80vh] max-h-[600px] p-0 flex flex-col pb-[env(safe-area-inset-bottom)]" showCloseButton={false}>
            <SheetTitle className="sr-only">AI Document Agent</SheetTitle>
            {chatContent}
          </SheetContent>
        </Sheet>
      )}
      <RateLimitDialog
        open={rateLimitDialog.open}
        onOpenChange={(open) => setRateLimitDialog((prev) => ({ ...prev, open }))}
        plan={userPlan}
        retryAfter={rateLimitDialog.retryAfter}
        type={rateLimitDialog.type}
        reason={rateLimitDialog.reason}
      />
      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to use the AI Agent" description="Sign in to chat with the agent and edit your document." />
    </>
  )
}
