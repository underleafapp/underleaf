import { useState, useRef, useCallback, useEffect } from "react"
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet"
import { SpinnerGapIcon, SpinnerIcon, SparkleIcon, PlusIcon, CheckSquareIcon, NotePencilIcon, TrashIcon, ArrowsDownUpIcon, FileTextIcon, SlidersHorizontalIcon, LayoutIcon, CaretDownIcon, KeyIcon, ArrowsInIcon, PlayIcon, ArrowCounterClockwiseIcon, SigmaIcon, WarningIcon, ImageIcon, ChartBarHorizontalIcon, QuotesIcon, BookOpenIcon, ListChecksIcon, ListIcon, FolderOpenIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { Skeleton } from "@/components/ui/skeleton"
import { logger } from "@/lib/client-logger"

import { TextFlip } from "@/components/text-flip"
import { AnimatePresence, motion } from "motion/react"
import { Marquee, MarqueeContent, MarqueeFade, MarqueeItem } from "@/components/kibo-ui/marquee"
import type { Block } from "@/types/block"
import { defaultPdfOptions, type PdfOptions } from "@/lib/api"
import type { SessionListItem } from "@/types/session"
import { ChatMessage } from "@/components/chat-message"
import { ChatInput } from "@/components/chat-input"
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

import { useApiKeys } from "@/lib/api-key-storage"
import type { ModelPreference, ModelId, ReasoningEffort } from "@/types/models"
import { MODEL_REGISTRY } from "@/types/models"
import { ApiKeySettings } from "@/components/api-key-settings"
import { WaitlistDialog } from "@/components/waitlist-dialog"
import { getApiUrl } from "@/lib/api-url"
import { uploadChatImage } from "@/lib/chat-upload"
import { cacheChatSession, getCachedChatSession, getOrphanedAgentBeforeSnapshots } from "@/lib/draft-storage"
import { getStorage } from "@/lib/storage-adapter"
import { play } from "cuelume"
import { RateLimitDialog } from "@/components/rate-limit-dialog"
import { isTauri } from "@/lib/is-tauri"

type ToolCallName = "setBlocks" | "addBlock" | "insertBlock" | "updateBlock" | "patchBlockContent" | "removeBlock" | "reorderBlocks" | "setTitle" | "setPdfOption" | "selectTemplate" | "compileDocument" | "revertChanges" | "readBlocks" | "showChanges"

interface AttachmentData {
  filename: string
  text: string
  preview: string
}

interface ChatEntry {
  id: string
  type: "message" | "tool_call" | "marker"
  role?: "user" | "assistant"
  content?: string
  toolName?: ToolCallName
  toolLabel?: string
  isStreaming?: boolean
  args?: Record<string, any>
  reasoning?: string
  attachments?: AttachmentData[]
}

interface RawMessage {
  role?: string
  content?: string | RawMessagePart[]
}

interface RawMessagePart {
  type?: string
  text?: string
  toolName?: string
  args?: Record<string, unknown>
  input?: Record<string, unknown>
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
      const content = typeof msg.content === "string" ? msg.content : ""
      if (isSystemMessage(msg)) {
        if (content.includes("COMPILATION DIAGNOSIS:") || content.includes("COMPILATION RESULT: ERROR")) {
          const cleanText = content.replace(/^SYSTEM:\s*/i, "")
          entries.push({ id: nextEntryId(), type: "message", role: "assistant", content: cleanText })
        }
        continue
      }

      if (!firstUserMessage) firstUserMessage = content
      entries.push({ id: nextEntryId(), type: "message", role: "user", content })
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
              entries.push({ id: nextEntryId(), type: "message", role: "assistant", content: qText, reasoning: attachReasoning(accumulatedReasoning) })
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
  selectTemplate: "Selected template",
  compileDocument: "Compiled document",
  revertChanges: "Reverted proposed changes",
  readBlocks: "Read Blocks",
  showChanges: "Showed changes",
}

function ThinkingIndicator() {
  return (
    <Marker role="status">
      <MarkerIcon>
        <SpinnerIcon className="size-3 animate-spin" />
      </MarkerIcon>
      <MarkerContent className="shimmer">Thinking...</MarkerContent>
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
          <button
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
}: AgentChatProps) {
  const { effectiveUserId, user } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const [isOpenInternal, setIsOpenInternal] = useState(false)
  const isOpen = openProp ?? isOpenInternal
  const setIsOpen = onOpenChange ?? setIsOpenInternal
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [status, setStatus] = useState<"idle" | "thinking" | "waiting" | "compiling">("idle")

  useEffect(() => {
    onStatusChange?.(status === "compiling" ? "thinking" : status)
  }, [status, onStatusChange])
  
  const [internalSessionId, setInternalSessionId] = useState<string | null>(null)
  const sessionId = propsSessionId !== undefined ? propsSessionId : internalSessionId
  const setSessionId = onSessionIdChange ?? setInternalSessionId
  const untitledChatCounter = useRef(0)
  const [sessionName, setSessionName] = useState("Untitled Chat 1")
  const [historySessions, setHistorySessions] = useState<SessionListItem[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const [isLoadingChat, setIsLoadingChat] = useState(false)
  const loadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false)
  const [rateLimitDialog, setRateLimitDialog] = useState<{
    open: boolean
    type: "kv" | "model" | "both_models"
    retryAfter: number | null
  }>({ open: false, type: "kv", retryAfter: null })
  const [showWaitlistDialog, setShowWaitlistDialog] = useState<string | null>(null)
  const { geminiApiKey, openAiApiKey } = useApiKeys()
  const apiKeysRef = useRef({ geminiApiKey: null as string | null, openAiApiKey: null as string | null })
  const [modelName, setModelName] = useState<string>(
    user ? "GPT-5.4 Mini" : "Gemini 3.5 Flash Lite"
  )
  const [modelPreference, setModelPreference] = useState<ModelPreference>("auto")
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>("medium")

  useEffect(() => {
    apiKeysRef.current = { geminiApiKey, openAiApiKey }
  }, [geminiApiKey, openAiApiKey])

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
    }
  }, [])

  const loadHistory = useCallback(async () => {
    setIsLoadingHistory(true)
    try {
      const res = await fetch(getApiUrl("/api/sessions"), {
        headers: { "x-user-id": effectiveUserId },
        credentials: "include",
      })
      if (res.ok) {
        setHistorySessions(await res.json())
      }
    } catch {
      toast.error("Failed to load chat history")
    }
    setIsLoadingHistory(false)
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

  const loadSession = useCallback(async (id: string) => {
    activeLoadSessionIdRef.current = id
    loadedSessionIdRef.current = id
    setAnimationKey(crypto.randomUUID())
    if (abortRef.current) {
      abortRef.current.abort()
    }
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

    // Try local cache first for instant display
    try {
      const cached = await getCachedChatSession(id)
      if (activeLoadSessionIdRef.current !== id) return
      if (cached && cached.entries.length > 0) {
        setEntries(cached.entries as ChatEntry[])
        loaded()
        if (cached.sessionName) setSessionName(cached.sessionName)
        if (cached.status === "waiting") {
          setStatus("waiting")
        }
      }
    } catch {
      // Cache miss or error — will fetch from server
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
        setEntries(newEntries)
        loaded()
        if (data.title) {
          const truncated = (data.title as string).length > 42 ? (data.title as string).slice(0, 42) + "…" : data.title as string
          setSessionName(truncated)
        }
        if (data.status === "waiting") {
          setStatus("waiting")
        }
        // Update local cache with fresh server data
        cacheChatSession(id, {
          entries: newEntries,
          sessionName: (data.title as string) || sessionName,
          status: data.status as string || "idle",
        }).catch(() => {})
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
    } catch {
      loaded()
    }
  }, [setSessionId, effectiveUserId, draftId])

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
  const onAgentAcceptChangesRef = useRef(onAgentAcceptChanges)
  const onAgentRejectChangesRef = useRef(onAgentRejectChanges)

  useEffect(() => { onAgentAcceptChangesRef.current = onAgentAcceptChanges }, [onAgentAcceptChanges])
  useEffect(() => { onAgentRejectChangesRef.current = onAgentRejectChanges }, [onAgentRejectChanges])

  // Snapshot tracking for agent turns
  const agentTurnCounterRef = useRef(0)
  const latestBeforeSnapshotIdRef = useRef<string | null>(null)
  const hasAgentSnapshotChangesRef = useRef(false)

  // Detect orphaned agent_before snapshots on mount (page refresh during agent turn)
  useEffect(() => {
    if (!draftId) return
    let cancelled = false
    getOrphanedAgentBeforeSnapshots(draftId).then(orphaned => {
      if (cancelled || orphaned.length === 0) return
      const latest = orphaned.reduce((a, b) => a.timestamp > b.timestamp ? a : b)
      const cleanup = () => {
        const storage = getStorage()
        orphaned.forEach(s => storage.deleteVersionSnapshot(s.id).catch(() => {}))
      }
      toast("Agent session appeared interrupted", {
        description: "Would you like to restore the state from before the agent turn?",
        action: {
          label: "Restore",
          onClick: async () => {
            const storage = getStorage()
            const full = await storage.getVersionSnapshots(draftId)
            const restored = full.find(s => s.id === latest.id)
            if (restored && restored.data) {
              const restoredBlocks = restored.data.blocks.map(r => ({
                id: r.id,
                type: r.type,
                data: { ...r.data },
              })) as Block[]
              onBlocksChange(restoredBlocks)
              onTitleChange(restored.data.title)
              onPdfOptionsChange(restored.data.pdfOptions as PdfOptions)
              toast.success("State restored")
            }
            cleanup()
          },
        },
        cancel: {
          label: "Dismiss",
          onClick: cleanup,
        },
        duration: 10000,
      })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [draftId, onBlocksChange, onTitleChange, onPdfOptionsChange])

  function deepCloneBlock(b: Block): Block {
    const file = (b.data as any)?.file
    const preview = (b.data as any)?.preview
    const clonedData = JSON.parse(JSON.stringify(b.data, (_key, value) => {
      if (value instanceof File || value instanceof Blob) return undefined
      return value
    }))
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

  const handleAbort = useCallback(() => {
    wasAbortedRef.current = true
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
  }, [])

  const newChat = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    setEntries([])
    setSessionId(null)
    setStatus("idle")
    setPendingChanges([])
    pendingSystemMessageRef.current = null
    untitledChatCounter.current += 1
    setSessionName(`Untitled Chat ${untitledChatCounter.current + 1}`)
    setAnimationKey(crypto.randomUUID())
    agentTurnCounterRef.current = 0
    latestBeforeSnapshotIdRef.current = null
    hasAgentSnapshotChangesRef.current = false
  }, [])

  function nextEntryId(): string {
    return crypto.randomUUID()
  }

  const applyAgentBlocks = useCallback((newBlocks: Block[]) => {
    const prevBlocks = latestBlocksRef.current

    // 1. Separate previous image blocks that have valid files
    const prevImageBlocks = prevBlocks.filter(
      b => b.type === "image" && b.data && ((b.data as any).file instanceof File || (b.data as any).file instanceof Blob)
    )

    // Keep track of which previous image blocks have been matched/used
    const matchedPrevIds = new Set<string>()

    // First pass: match by ID
    const firstPassBlocks = newBlocks.map((b) => {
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
  }, [onBlocksChange])

  const sendMessage = useCallback(
    (text: string, isSystemSilent = false, preserveSnapshot = false, attachments?: AttachmentData[]) => {
      if (!text.trim()) return

      if (userPlan === "anonymous" && !isSystemSilent) {
        setShowWaitlistDialog("AI Agent")
        return
      }

      if (!isSystemSilent) {
        Analytics.chatMessageSent(text.length)
      }

      if (!sessionId) {
        isCreatingNewSessionRef.current = true
        const truncated = text.length > 42 ? text.slice(0, 42) + "…" : text
        setSessionName(truncated)
      }

      queueRef.current = queueRef.current.then(async () => {
        const gen = ++generationRef.current
        wasAbortedRef.current = false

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
        setPendingChanges([])
        agentTouchedBlockIdsRef.current.clear()
        agentRemovedBlockIdsRef.current.clear()
        blocksSnapshotRef.current = { blocks: latestBlocksRef.current.map(deepCloneBlock), title: latestTitleRef.current, pdfOptions: { ...latestPdfOptionsRef.current } }

        // Also save a persistent agent_before snapshot for rollback across page reloads
        if (draftId) {
          agentTurnCounterRef.current++
          const storage = getStorage()
          storage.saveVersionSnapshot(
            draftId,
            latestTitleRef.current,
            latestBlocksRef.current,
            null,
            latestPdfOptionsRef.current,
            undefined,
            {
              type: "agent_before",
              agentSessionId: sessionId ?? undefined,
              agentTurnIndex: agentTurnCounterRef.current,
              label: `Agent turn ${agentTurnCounterRef.current}`,
            },
          ).then(() => {}).catch(() => {})
        }
      }

      const controller = new AbortController()
      abortRef.current = controller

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
          body: JSON.stringify({
            sessionId,
            draftId,
            message: messageToSend,
            blocks: latestBlocksRef.current,
            title: latestTitleRef.current,
            pdfOptions: latestPdfOptionsRef.current,
            blockDefaults,
            geminiApiKey: apiKeysRef.current.geminiApiKey || undefined,
            openAiApiKey: apiKeysRef.current.openAiApiKey || undefined,
            modelPreference,
            reasoningEffort,
          }),
          signal: controller.signal,
        })

        if (!response.ok) {
          if (response.status === 429) {
            setStatus("idle")
            const errBody = await response.json().catch(() => ({})) as Record<string, unknown>
            setRateLimitDialog({
              open: true,
              type: "kv",
              retryAfter: (errBody.retryAfter as number) ?? 60,
            })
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

        while (true) {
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
            } catch {
              continue
            }

            if (data.sessionId) {
              setSessionId(data.sessionId as string)
            }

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
                      content: last.content + content,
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
                      content,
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
                if (data.title) onTitleChange(data.title as string)
                if (data.pdfOptions) {
                  onPdfOptionsChange(data.pdfOptions as PdfOptions)
                }
                setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
                break
              case "question": {
                const q = data.question as string
                const reasoning = pendingReasoningRef.current
                pendingReasoningRef.current = ""
                setSessionId(data.sessionId as string)
                setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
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
                      type: "message",
                      role: "assistant",
                      content: q,
                      reasoning: reasoning || undefined,
                    },
                  ]
                })
                break
              }
              case "complete": {
                if (data.sessionId) setSessionId(data.sessionId as string)
                if (data.sessionTitle) {
                  const truncated = (data.sessionTitle as string).length > 42 ? (data.sessionTitle as string).slice(0, 42) + "…" : (data.sessionTitle as string)
                  setSessionName(truncated)
                }
                loadHistory()
                const finalBlocks = (data.blocks as Block[]) || latestBlocksRef.current
                const finalTitle = (data.title as string) || latestTitleRef.current
                const finalPdfOptions = (data.pdfOptions as PdfOptions) || latestPdfOptionsRef.current

                let mergedFinalBlocks = finalBlocks
                if (data.blocks) {
                  applyAgentBlocks(finalBlocks)
                  mergedFinalBlocks = latestBlocksRef.current
                } else {
                  mergedFinalBlocks = latestBlocksRef.current
                }
                if (data.title) onTitleChange(finalTitle)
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
                  if (!res.success) {
                    setStatus("thinking")
                    const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
                    const diagnosis = await diagnoseCompilationErrors(
                      mergedFinalBlocks, finalTitle, finalPdfOptions, res.sourceMap, res.diagnostics,
                    )
                    if (diagnosis.nonBlockError) {
                      sendMessage(`SYSTEM: COMPILATION DIAGNOSIS: ${diagnosis.nonBlockError}\n\nPlease fix the issue.`, true, true)
                      break
                    }
                    if (diagnosis.culpritCount > 0) {
                      let msg = `SYSTEM: COMPILATION DIAGNOSIS: Found ${diagnosis.culpritCount} culprit block${diagnosis.culpritCount > 1 ? "s" : ""} causing compilation errors.`
                      for (const c of diagnosis.culprits) {
                        msg += `\n\n- Block "${c.blockName || c.blockType}" (id: ${c.blockId}, type: ${c.blockType}): ${c.error}`
                      }
                      msg += `\n\nFix these blocks with updateBlock, then call complete().`
                      sendMessage(msg, true, true)
                    }
                    break
                  }
                }

                setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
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
                // Save agent_after snapshot for rollback
                if (draftId && latestBeforeSnapshotIdRef.current) {
                  hasAgentSnapshotChangesRef.current = true
                  const storage = getStorage()
                  storage.saveVersionSnapshot(
                    draftId,
                    latestTitleRef.current,
                    latestBlocksRef.current,
                    null,
                    latestPdfOptionsRef.current,
                    undefined,
                    {
                      type: "agent_after",
                      agentSessionId: sessionId ?? undefined,
                      agentTurnIndex: agentTurnCounterRef.current,
                      parentSnapshotId: latestBeforeSnapshotIdRef.current,
                      label: `Agent result turn ${agentTurnCounterRef.current}`,
                    },
                  ).then(() => {
                    latestBeforeSnapshotIdRef.current = null
                  }).catch(() => {})
                }
                play("success")
                break
              }
              case "tool_error": {
                const errorMsg = (data.message || data.error || "Tool execution failed") as string
                setStatus("idle")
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
                      type: "message",
                      role: "assistant",
                      content: `⚠️ Tool Error: ${errorMsg}`,
                    },
                  ]
                })
                break
              }
              case "compile_request": {
                setSessionId(data.sessionId as string)
                if (data.blocks) applyAgentBlocks(data.blocks as Block[])
                if (data.title) onTitleChange(data.title as string)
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
                const isRateLimited = errMsg === "MODEL_RATE_LIMITED" ||
                                      errMsg === "RATE_LIMIT_EXCEEDED" ||
                                      errMsg.toLowerCase().includes("rate limit") ||
                                      errMsg.toLowerCase().includes("rate_limit") ||
                                      errMsg.toLowerCase().includes("ratelimit") ||
                                      errMsg.includes("429")

                if (isBothRateLimited || isRateLimited) {
                  setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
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

                // Save agent_after snapshot on error (partial state)
                if (draftId && latestBeforeSnapshotIdRef.current) {
                  const storage = getStorage()
                  storage.saveVersionSnapshot(
                    draftId,
                    latestTitleRef.current,
                    latestBlocksRef.current,
                    null,
                    latestPdfOptionsRef.current,
                    undefined,
                    {
                      type: "agent_after",
                      agentSessionId: sessionId ?? undefined,
                      agentTurnIndex: agentTurnCounterRef.current,
                      parentSnapshotId: latestBeforeSnapshotIdRef.current,
                      label: `Agent error turn ${agentTurnCounterRef.current}`,
                    },
                  ).then(() => {
                    latestBeforeSnapshotIdRef.current = null
                  }).catch(() => {})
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
        } catch (err: unknown) {
        if (
          err instanceof Error &&
          err.name !== "AbortError" &&
          gen === generationRef.current
        ) {
          // Save agent_after snapshot on connection error
          if (draftId && latestBeforeSnapshotIdRef.current) {
            const storage = getStorage()
            storage.saveVersionSnapshot(
              draftId,
              latestTitleRef.current,
              latestBlocksRef.current,
              null,
              latestPdfOptionsRef.current,
              undefined,
              {
                type: "agent_after",
                agentSessionId: sessionId ?? undefined,
                agentTurnIndex: agentTurnCounterRef.current,
                parentSnapshotId: latestBeforeSnapshotIdRef.current,
                label: `Agent disconnected turn ${agentTurnCounterRef.current}`,
              },
            ).then(() => {
              latestBeforeSnapshotIdRef.current = null
            }).catch(() => {})
          }
          if (!navigator.onLine) {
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
            setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
            setRateLimitDialog({ open: true, type: "both_models", retryAfter: 30 })
            setStatus("idle")
          } else if (err.message === "MODEL_RATE_LIMITED" || err.message === "RATE_LIMIT_EXCEEDED" || err.message.includes("429") || err.message.includes("Rate limit")) {
            setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
            setRateLimitDialog({ open: true, type: "model", retryAfter: 30 })
            setStatus("idle")
          } else if (err.message === "MODEL_UNAVAILABLE") {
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
        if (gen === generationRef.current && !wasAbortedRef.current) {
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
            // Cache latest entries after stream completes
            if (sessionId) {
              cacheChatSession(sessionId, {
                entries: updated,
                sessionName,
                status: pendingCompileRef.current ? "compiling" : "idle",
              }).catch(() => {})
            }
            return updated
          })
          loadHistory()
        }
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
            compileSuccess = res.success
            compileErr = res.error || "Compilation failed"
          } else {
            const { submitCompile } = await import("@/lib/api")
            await submitCompile(
              latestTitleRef.current,
              latestBlocksRef.current,
              latestPdfOptionsRef.current,
            )
            compileSuccess = true
          }
          // Show diff of agent's changes
          setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          if (compileSuccess) {
            sendMessage(`SYSTEM: COMPILATION RESULT: SUCCESS\nThe document compiled successfully with no errors.`, true, true)
          } else {
            sendMessage(`SYSTEM: COMPILATION RESULT: ERROR\n${compileErr}`, true, true)
          }
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : "Unknown compilation error"
          let fullError = errorMessage
          try {
            const { CompileError } = await import("@/lib/typst")
            if (err instanceof CompileError) {
              fullError = (err as any).details || errorMessage
            }
          } catch {}
          // Show diff even on compilation error
          setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          sendMessage(`SYSTEM: COMPILATION RESULT: ERROR\n${fullError}`, true, true)
        }
      } else if (gen === generationRef.current && !text.startsWith("SYSTEM") && onComplete) {
        // Auto-compile after agent turn if changes were made
        const currentPending = pendingChangesRef.current
        if (currentPending.length > 0) {
          setStatus("compiling")
          const result = await onComplete(
            latestBlocksRef.current,
            latestTitleRef.current,
            latestPdfOptionsRef.current,
          )
          setPendingChanges(computeChanges(blocksSnapshotRef.current.blocks, latestBlocksRef.current))
          setStatus("idle")
          const msg = result.success
            ? `SYSTEM: COMPILATION RESULT: SUCCESS\nThe document compiled successfully with no errors.`
            : `SYSTEM: COMPILATION RESULT: ERROR\n${result.error ?? "Compilation failed"}`
           sendMessage(msg, true, true)
        }
      }
      }).catch((err: unknown) => logger.error("Agent chat promise failed", { error: err instanceof Error ? err.message : String(err) }))
    },
    [
      sessionId,
      effectiveUserId,
      loadHistory,
      onBlocksChange,
      onTitleChange,
      onPdfOptionsChange,
      onComplete,
    ],
  )

  const handleAcceptChanges = useCallback(() => {
    blocksSnapshotRef.current = {
      blocks: latestBlocksRef.current.map(deepCloneBlock),
      title: latestTitleRef.current,
      pdfOptions: { ...latestPdfOptionsRef.current },
    }
    setPendingChanges([])
    onAgentAcceptChanges?.()
  }, [onAgentAcceptChanges])

  const handleRejectChanges = useCallback(() => {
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
    setPendingChanges([])
    onAgentRejectChanges?.(result, snap.title, snap.pdfOptions)

    // Sync reverted state to server KV session so reloading won't load rejected blocks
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
      }).then(() => loadHistory()).catch(() => loadHistory())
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
  }, [onBlocksChange, onTitleChange, onPdfOptionsChange, onAgentRejectChanges, sessionId, draftId, effectiveUserId, userPlan, loadHistory])

  useEffect(() => {
    if (pendingChanges.length === 0) return

    const handler = (e: KeyboardEvent) => {
      const isInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement).isContentEditable
      if (isInput) return

      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      const isWeb = !isTauri()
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
            <button
              onClick={() => setApiKeyDialogOpen(true)}
              className={cn(
                "text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted",
                geminiApiKey && "text-primary"
              )}
              title="API Keys"
            >
              <KeyIcon className="size-4" />
            </button>
            <button
              onClick={newChat}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
              title="New chat"
            >
              <PlusIcon weight="regular" className="size-4" />
            </button>
            <button
              onClick={() => setIsOpen(false)}
              className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-muted"
              title="Minimize"
            >
              <ArrowsInIcon className="size-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col">
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="flex-1 min-h-0">
          <MessageScrollerViewport>
            <MessageScrollerContent
              aria-busy={status === "thinking" || undefined}
              className={cn("px-4 pb-4", entries.length > 0 && "pt-12")}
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
                  <SparkleIcon className="size-8 mb-3 opacity-50" />
                  <p className="text-sm font-medium text-foreground mb-3">
                    What can I help you with?
                  </p>
                  <div className="text-xs text-muted-foreground h-5">
                    <TextFlip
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
                    <MarqueeContent speed={40}>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Create a cover page with title 'My Document'")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <LayoutIcon className="size-3" />
                          Create a cover page
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add a code block with Python")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <NotePencilIcon className="size-3" />
                          Add a code block
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Insert a table with 3 columns and 4 rows")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <FileTextIcon className="size-3" />
                          Insert a table
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Write a report about climate change with sections")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <FileTextIcon className="size-3" />
                          Write a full document
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add a math equation")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <SigmaIcon className="size-3" />
                          Add math
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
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
                    <MarqueeContent speed={40} direction="right">
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add an image with a caption")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ImageIcon className="size-3" />
                          Add an image
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Create a bar chart showing sales data")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ChartBarHorizontalIcon className="size-3" />
                          Create a chart
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add a blockquote with a citation")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <QuotesIcon className="size-3" />
                          Add a blockquote
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add a definition card for a key term")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <BookOpenIcon className="size-3" />
                          Add a definition
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Add a problem set with 5 questions")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ListChecksIcon className="size-3" />
                          Add a problem set
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
                          onClick={() => sendMessage("Insert a table of contents")}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          <ListIcon className="size-3" />
                          Add table of contents
                        </button>
                      </MarqueeItem>
                      <MarqueeItem>
                        <button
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

                return null
              })}

              {status === "thinking" && (
                <MessageScrollerItem messageId="thinking-indicator">
                  <ThinkingIndicator />
                </MessageScrollerItem>
              )}
              {status === "compiling" && (
                <MessageScrollerItem messageId="compiling-indicator">
                  <ThinkingIndicator />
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

      <div className="flex flex-col shrink-0">
        <ChatInput
          onSend={(text, inputAttachments) => {
            const atts = inputAttachments?.map((a) => ({
              filename: a.filename,
              text: a.text,
              preview: a.preview,
            }))
            sendMessage(text, false, false, atts)
          }}
          onAbort={status === "thinking" ? handleAbort : undefined}
          blockSend={status !== "idle" && status !== "waiting"}
          placeholder="Paste document or ask for edits..."
          modelName={modelName}
          modelPreference={modelPreference}
          onModelChange={(model) => {
            if (userPlan === "anonymous" && MODEL_REGISTRY[model as ModelId]?.provider === "openai" && !openAiApiKey) {
              setShowWaitlistDialog("OpenAI models")
              return
            }
            setModelPreference(model)
          }}
          reasoningEffort={reasoningEffort}
          onReasoningEffortChange={setReasoningEffort}
          userPlan={userPlan}
          hasOpenAiKey={!!openAiApiKey}
          hasGeminiKey={!!geminiApiKey}
          onAuthRequired={() => {
            setShowWaitlistDialog("OpenAI models")
          }}
          onUploadImage={(file, attachmentId) =>
            uploadChatImage(file, attachmentId, effectiveUserId)
          }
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
          title="AI Document Assistant"
        >
          {status === "thinking" ? (
            <SpinnerGapIcon className="size-4 animate-spin" />
          ) : (
            <SparkleIcon className="size-4" />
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
            <SheetTitle className="sr-only">AI Document Assistant</SheetTitle>
            {chatContent}
          </SheetContent>
        </Sheet>
      )}
      <ApiKeySettings open={apiKeyDialogOpen} onOpenChange={setApiKeyDialogOpen} />
      <RateLimitDialog
        open={rateLimitDialog.open}
        onOpenChange={(open) => setRateLimitDialog((prev) => ({ ...prev, open }))}
        plan={userPlan}
        retryAfter={rateLimitDialog.retryAfter}
        type={rateLimitDialog.type}
        hasApiKeys={!!(geminiApiKey || openAiApiKey)}
        onConfigureApiKeys={() => setApiKeyDialogOpen(true)}
      />
      <WaitlistDialog
        open={showWaitlistDialog !== null}
        onOpenChange={(open) => { if (!open) setShowWaitlistDialog(null) }}
        feature={showWaitlistDialog ?? "AI Agent"}
        source="agent_chat"
      />
    </>
  )
}
