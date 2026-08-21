import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState, useRef, useEffect, useCallback, useMemo } from "react"
import { useDraft } from "@/lib/use-draft"
import { collectBlockLabels } from "@/lib/block-labels"
import { useBreakpoint } from "@/lib/use-media-query"
import { getMaxDrafts, deleteCachedChatSession } from "@/lib/draft-storage"
import { useDraftStore } from "@/lib/draft-store"
import { uploadWithRetry } from "@/lib/upload-service"
import { createImagePreview } from "@/lib/image-preview"
import { assertImageDecodable } from "@/lib/image-compression"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { MagnifyingGlassIcon, SlidersIcon, FileTextIcon, ClockIcon, DotsSixVerticalIcon, XIcon, DotsThreeIcon, ClockCounterClockwiseIcon, DownloadSimpleIcon, PlusIcon, BookIcon, CheckIcon, TrashIcon, SquaresFourIcon, ChatTextIcon, PencilIcon, RocketIcon, SignInIcon, ClipboardIcon, CursorIcon, ArrowCounterClockwiseIcon, ArrowClockwiseIcon, PlayIcon, UploadIcon, TerminalIcon, CheckSquareIcon, CopyIcon, EyeIcon, EyeSlashIcon, CodeIcon, FloppyDiskIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

import { EditorToolbar } from "@/components/editor-toolbar"
import { TerminalPanel, type TerminalPanelHandle, type RunResultPayload, type RunState, parseRunResult } from "@/components/terminal-panel"

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import {
  reorderSingleBlock,
  reorderMultiBlocks,
  moveBlocksToTop as moveBlocksToTopOperation,
  moveBlocksToBottom as moveBlocksToBottomOperation,
  insertBlockAt as insertBlockAtOperation,
  removeBlocksById,
  updateBlockData,
} from "@/lib/block-operations"
import { Analytics } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"
import { useRegisterCommands, type Command } from "@/components/command-menu"
import { OnboardingTour } from "@/components/onboarding-tour"
import { consumeNewSignupPending, hasNewSignupPending, isTourCompleted, TOUR_BLOCK_ADDED_EVENT, TOUR_COMPILE_EVENT } from "@/lib/onboarding"
import { useTheme } from "@/lib/theme-provider"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu"
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@/components/ui/context-menu"
import type { Block, BlockType, ImageBlockData, BarChartBlockData } from "@/types/block"
import { getDefaultBlockName, getDefaultData, ALL_BLOCK_TYPES } from "@/types/block"
import { useUserDefaults } from "@/lib/user-defaults"
import type { BlockDefaultsMap } from "@/lib/user-defaults"
import { DropIndicator } from "@/components/drop-indicator"
import { SwipeableBlock, BlockCardContent, icons, labels as blockLabels, blockColors, getPreview } from "@/components/sortable-block"
import type { BlockRowActions } from "@/components/sortable-block"
import { SwipeableChatItem } from "@/components/swipeable-chat-item"
import { BlockPickerPopover } from "@/components/block-picker-popover"
import { BlockPickerDock } from "@/components/block-picker-dock"
import { BlockEditor } from "@/components/block-editor"
import { FocusModeEditor } from "@/components/focus-mode-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { motion, AnimatePresence } from "motion/react"
import { AgentChat } from "@/components/agent-chat"
import { useCompile, useExportDocx } from "@/lib/use-compile"
import { toast } from "sonner"
import { clearImageCompileCache, type PdfOptions } from "@/lib/api"
import { getApiUrl } from "@/lib/api-url"
import { createCheckoutSession, checkDocxExport } from "@/lib/payments"
import { getStorage, desktopOpenFile, desktopSaveAs, exportToUnderleafBlob, downloadBlob, importFromUnderleafFile } from "@/lib/storage-adapter"
import { exportBlockPng, exportBlockSvg } from "@/lib/export-block"
import { exportToMarkdownBlob, exportToHtmlBlob } from "@/lib/export-markdown"
import { isDesktop as isDesktopEnv, isMacOS } from "@/lib/desktop-env"
import { invoke, on } from "@/lib/desktop-bridge"
import { shouldConfirmRun } from "@/lib/code-run-safety"
import { useDraftImageUpload } from "@/hooks/use-draft-image-upload"
import { focusEditorBlock, subscribeToEditorNavigation } from "@/lib/editor-navigation"
import type { MenuAction } from "@/lib/desktop-menu-actions"

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"


import { validateBlocks, validatePdfOptions, validateImageFile, isImageFile } from "@/lib/validation"
import { isCodeFile, EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { CompileError } from "@/lib/typst"
import { useCompileStore } from "@/lib/compile-store"
import { isDefaultTitle, maybeAutoTitle } from "@/lib/auto-title"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import { copyText } from "@/lib/clipboard"
import { isEditingTarget } from "@/lib/is-editing-target"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { formatRelativeTime } from "@/lib/use-relative-time"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { TemplatePicker } from "@/components/template-picker"
import { SaveTemplateDialog } from "@/components/save-template-dialog"
import { DownloadDialog } from "@/components/download-dialog"
import { ImportDialog } from "@/components/import-dialog"
import { DocumentImportReviewDialog } from "@/components/document-import-review-dialog"
import { loadCustomTemplates, deleteCustomTemplate } from "@/lib/template-storage"
import { importModelToBlocks } from "@/lib/import-model-to-blocks"
import { releaseImportPreviews, type DocumentImportResult, type ImportItem } from "@/lib/import-model"
import { releasePreviewUrl } from "@/lib/image-preview-lifecycle"
import { importDocument, mergeCloudOcrResult } from "@/lib/document-import"
import { getBlockLimit as getBlockLimitForPlan, getImageLimit as getImageLimitForPlan, getPdfImportLimits } from "@/lib/plan-limits"
import { BLOCK_CATALOG } from "@/lib/block-catalog"
import { modDisplay } from "@/lib/platform"

import type { TemplateDefinition } from "@/types/template"
import { SignInDialog } from "@/components/sign-in-dialog"
import { DocumentSettingsSheet } from "@/components/settings-dialog"
import { ErrorBoundary } from "@/components/error-boundary"

function NewAssignmentWrapper() {
  return (
    <ErrorBoundary>
      <NewAssignment />
    </ErrorBoundary>
  )
}

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; template?: string; upgrade?: string } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.template === "string") result.template = search.template
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
    return result
  },
  component: NewAssignmentWrapper,
})

function findBlockById(blocks: Block[], id: string): Block | undefined {
  return blocks.find(b => b.id === id)
}

function diffBlockIds(prev: Block[], next: Block[]): Set<string> {
  if (prev.length !== next.length) {
    const ids = new Set<string>()
    for (const b of prev) ids.add(b.id)
    for (const b of next) ids.add(b.id)
    return ids
  }
  const ids = new Set<string>()
  for (let i = 0; i < next.length; i++) {
    if (prev[i] !== next[i]) {
      ids.add(prev[i].id)
      ids.add(next[i].id)
    }
  }
  return ids
}

function DragOverlayContent({ blockId, blocks, multiDragCount }: { blockId: string; blocks: Block[]; multiDragCount: number }) {
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  if (blockId.startsWith("dock:")) {
    const type = blockId.replace("dock:", "") as BlockType
    const Icon = icons[type]
    return (
      <Card size="sm" className="shadow-xl opacity-90">
        <CardContent className="flex items-center gap-2">
          <Icon className={cn("size-4 shrink-0", showBlockIconColors ? (blockColors[type] ?? "text-muted-foreground") : "text-muted-foreground")} />
          <span className="text-sm font-medium">{blockLabels[type]}</span>
        </CardContent>
      </Card>
    )
  }
  if (multiDragCount > 1) {
    return (
      <Card size="sm" className="shadow-xl opacity-90">
        <CardContent className="flex items-center gap-2">
          <DotsSixVerticalIcon weight="regular" className="size-4 text-muted-foreground shrink-0" />
          <span className="text-sm font-medium">Move {multiDragCount} blocks</span>
        </CardContent>
      </Card>
    )
  }
  const block = findBlockById(blocks, blockId)
  if (!block) return null
  return (
    <Card size="sm" className="shadow-xl opacity-90">
      <CardContent className="flex items-center gap-2">
        <DotsSixVerticalIcon weight="regular" className="size-4 text-muted-foreground shrink-0" />
        <BlockCardContent block={block} showRichPreview />
      </CardContent>
    </Card>
  )
}


function formatConciseDistance(dateInput: Date | string | number): string {
  const date = new Date(dateInput)
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (isNaN(diffInSeconds) || diffInSeconds < 45) return "now"
  
  const diffInMinutes = Math.floor(diffInSeconds / 60)
  if (diffInMinutes < 60) return `${diffInMinutes}m`
  
  const diffInHours = Math.floor(diffInMinutes / 60)
  if (diffInHours < 24) return `${diffInHours}h`
  
  const diffInDays = Math.floor(diffInHours / 24)
  if (diffInDays < 7) return `${diffInDays}d`

  const diffInWeeks = Math.floor(diffInDays / 7)
  if (diffInWeeks < 4) return `${diffInWeeks}w`

  const diffInMonths = Math.floor(diffInDays / 30)
  if (diffInMonths < 12) return `${diffInMonths}mo`

  const diffInYears = Math.floor(diffInDays / 365)
  return `${diffInYears}y`
}

function NewAssignment() {
  const { draft: requestedDraftId, template: fallbackTemplate } = Route.useSearch()
  const navigate = useNavigate()
  const { user, effectiveUserId, loading } = useAuth()
  const userPlan = user?.plan ?? "anonymous"

  const { isLoaded, draftId, blocks, setBlocks, selectedId, setSelectedId, title, setTitle, pdfOptions, setPdfOptions, variables, agentSessionId, setAgentSessionId, recentDrafts, switchDraft, createNewDraft, undo, redo, canUndo, canRedo, pushUndo, pushUndoDebounced, finalizeUndoGroup, beginUndoTransaction, cancelUndoTransaction, saveStatus, saveNow, versions, loadVersions, restoreVersion } = useDraft(requestedDraftId, userPlan, fallbackTemplate)
  const isDesktop = useBreakpoint("desktop")
  const isWide = useBreakpoint("wide")

  // The Electron menu IPC effect binds first-render closures, so handlers
  // must read the current breakpoint through a ref instead of capturing it.
  const isWideRef = useRef(isWide)
  useEffect(() => { isWideRef.current = isWide }, [isWide])

  const leftPanelWidth = useEditorUIStore((s) => s.leftPanelWidth)
  const setLeftPanelWidth = useEditorUIStore((s) => s.setLeftPanelWidth)
  const rightPanelWidth = useEditorUIStore((s) => s.rightPanelWidth)
  const setRightPanelWidth = useEditorUIStore((s) => s.setRightPanelWidth)
  const leftSidebarTab = useEditorUIStore((s) => s.leftSidebarTab)
  const setLeftSidebarTab = useEditorUIStore((s) => s.setLeftSidebarTab)
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const [chatSessions, setChatSessions] = useState<{ id: string; title: string; updatedAt?: string | number }[]>([])
  const [isLoadingChatSessions, setIsLoadingChatSessions] = useState(false)
  const [chatSearch, setChatSearch] = useState("")
  const [renamingSession, setRenamingSession] = useState<{ id: string; title: string } | null>(null)
  const [renameInput, setRenameInput] = useState("")
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null)
  const showBlockDock = useEditorUIStore((s) => s.showBlockDock)
  const setShowBlockDock = useEditorUIStore((s) => s.setShowBlockDock)
  const showPdfPreview = useEditorUIStore((s) => s.showPdfPreview)
  const setShowPdfPreview = useEditorUIStore((s) => s.setShowPdfPreview)

  const sessionSearchIndex = useMemo(() => createFuzzyIndex(chatSessions, ["title"]), [chatSessions])
  const filteredSessions = filterWithFallback(chatSessions, sessionSearchIndex, chatSearch, (s) => [s.title ?? ""])

  const skipAutoSelectRef = useRef(false)

  const agentSessionIdRef = useRef(agentSessionId)
  useEffect(() => { agentSessionIdRef.current = agentSessionId }, [agentSessionId])

  const loadChatSessions = useCallback(async () => {
    setIsLoadingChatSessions(true)
    try {
      const res = await fetch(getApiUrl("/api/sessions"), {
        headers: { "x-user-id": effectiveUserId },
      })
      if (res.ok) {
        const sessions = await res.json() as { id: string; title: string; updatedAt?: number; draftId?: string }[]
        setChatSessions(sessions)
        const currentId = agentSessionIdRef.current
        const draftSessions = sessions.filter((s: any) => !s.draftId || s.draftId === draftId)
        if (!skipAutoSelectRef.current && draftSessions.length > 0 && (!currentId || !sessions.some((s: any) => s.id === currentId))) {
          setAgentSessionId(draftSessions[0].id)
        }
        skipAutoSelectRef.current = false
      }
    } catch {}
    setIsLoadingChatSessions(false)
  }, [effectiveUserId, setAgentSessionId, draftId])

  useEffect(() => {
    if (leftSidebarTab === "history") {
      loadChatSessions()
    }
  }, [leftSidebarTab, loadChatSessions])

  const { blockDefaults, saveBlockDefault, clearBlockDefault } = useUserDefaults()

  const compileAbortControllerRef = useRef<AbortController | null>(null)
  const autoTitlePendingRef = useRef(false)
  const lastCompiledBlockHashesRef = useRef<Map<string, string>>(new Map())
  const pendingUserCompileRef = useRef<string | null>(null)

  function recordCompiledHashes(bs: Block[]) {
    const hashes = new Map<string, string>()
    for (const b of bs) {
      const hash = JSON.stringify({ data: { ...b.data, file: undefined, preview: undefined }, disabled: b.disabled })
      hashes.set(b.id, hash)
    }
    lastCompiledBlockHashesRef.current = hashes
  }

  const handleAbortCompile = () => {
    compileAbortControllerRef.current?.abort()
  }

  useEffect(() => {
    return () => {
      compileAbortControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    clearImageCompileCache()
    useCompileStore.getState().clearPdfUrl()
    useCompileStore.getState().setError(null)
    useCompileStore.getState().setCulprits(null)
    return clearImageCompileCache
  }, [draftId])



  function countBlocks(bs: Block[]): number {
    return bs.length
  }

  function countImages(bs: Block[]): number {
    return bs.filter(b => b.type === "image").length
  }

  function canAddImages(current: Block[], adding: number): boolean {
    if (userPlan === "premium") return true
    const limit = getImageLimitForPlan(userPlan)
    if (countImages(current) + adding > limit) {
      setShowUpgradeDialog("images")
      toast.error(`Image limit reached (${limit}). Upgrade your plan to add more images.`)
      return false
    }
    return true
  }

  function getBlockLimit(): number {
    return getBlockLimitForPlan(userPlan)
  }

  function canAddBlocks(current: Block[], adding: number): boolean {
    const limit = getBlockLimit()
    const total = countBlocks(current) + adding
    if (total > limit) {
      if (userPlan === "premium") {
        toast.error(`Block limit reached (${limit}). Delete some blocks to continue.`)
      } else {
        setShowUpgradeDialog("blocks")
      }
      return false
    }
    return true
  }

  useEffect(() => {
    if (isLoaded && draftId) {
      navigate({
        to: "/new",
        search: { draft: draftId },
        replace: true,
      })
    }
  }, [draftId, isLoaded, navigate])
  const error = useCompileStore((s) => s.error)
  const culprits = useCompileStore((s) => s.culprits)
  const proposedFixes = useCompileStore((s) => s.proposedFixes)
  const globalFixError = useCompileStore((s) => s.globalFixError)
  const isAiFixing = useCompileStore((s) => s.isAiFixing)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const [selectionMode, setSelectionMode] = useState(false)
  const [multiDragBlockIds, setMultiDragBlockIds] = useState<Set<string>>(new Set())
  const [deleteTargetIds, setDeleteTargetIds] = useState<string[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [fileDropIndex, setFileDropIndex] = useState<number | null>(null)
  const fileDropIndexRef = useRef<number | null>(null)
  const [showUpgradeDialog, setShowUpgradeDialog] = useState<string | null>(null)
  const [showDraftLimitDialog, setShowDraftLimitDialog] = useState(false)
  const [showUpgradeSignInDialog, setShowUpgradeSignInDialog] = useState(false)
  const [blockSearch, setBlockSearch] = useState("")
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [restoredVersionId, setRestoredVersionId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [showDocxLimitDialog, setShowDocxLimitDialog] = useState(false)
  const [showDownloadDialog, setShowDownloadDialog] = useState(false)
  const [dialogCompressionEnabled, setDialogCompressionEnabled] = useState(false)
  const [dialogCompressionLevel, setDialogCompressionLevel] = useState(70)

  const handleDownloadClick = () => {
    setDialogCompressionEnabled(pdfOptions.imageCompression?.enabled ?? false)
    setDialogCompressionLevel(pdfOptions.imageCompression?.level ?? 70)
    setShowDownloadDialog(true)
  }

  const handleConfirmDownload = () => {
    handleCompileAndDownload(
      dialogCompressionEnabled
        ? { enabled: true, level: dialogCompressionLevel }
        : { enabled: false },
    )
  }

  const handleSaveAsTemplate = () => {
    setSaveTemplateOpen(true)
  }
  const [showTerminal, setShowTerminal] = useState(false)
  const terminalRef = useRef<TerminalPanelHandle>(null)
  const [runState, setRunState] = useState<RunState | null>(null)
  const [confirmRun, setConfirmRun] = useState<{
    blockId: string
    code: string
    language: string
    args: string
    reasons: string[]
  } | null>(null)
  const imageUpload = useDraftImageUpload()
  const pendingRunResultsRef = useRef(new Map<string, RunResultPayload>())
  const runStateRef = useRef<RunState | null>(null)
  const updateRunState = (next: RunState | null) => {
    runStateRef.current = next
    setRunState(next)
  }
  const blocksRef = useRef(blocks)
  useEffect(() => { blocksRef.current = blocks }, [blocks])
  const userRef = useRef(user)
  useEffect(() => { userRef.current = user }, [user])
  const underleafInputRef = useRef<HTMLInputElement>(null)
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const docxInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const [centerTab, setCenterTab] = useState<"editor" | "agent">("editor")
  const [focusMode, setFocusMode] = useState(false)
  const [focusActiveBlockId, setFocusActiveBlockId] = useState<string | null>(null)
  const focusEntryTabRef = useRef<"editor" | "agent">("editor")
  const focusDraftIdRef = useRef(draftId)

  const enterFocusMode = useCallback(() => {
    const currentBlocks = useDraftStore.getState().blocks
    const persistedSelection = useDraftStore.getState().selectedId
    const initialBlockId = currentBlocks.some((block) => block.id === persistedSelection)
      ? persistedSelection
      : currentBlocks[0]?.id ?? null
    focusEntryTabRef.current = centerTab
    setCenterTab("editor")
    setMobileBlocksOpen(false)
    setFocusActiveBlockId(initialBlockId)
    setFocusMode(true)
    if (initialBlockId) focusEditorBlock(initialBlockId)
  }, [centerTab])

  const exitFocusMode = useCallback(() => {
    const activeElement = document.activeElement
    if (activeElement instanceof HTMLElement) activeElement.blur()
    finalizeUndoGroup()
    const currentSelection = useDraftStore.getState().selectedId
    const activeStillExists = focusActiveBlockId
      && useDraftStore.getState().blocks.some((block) => block.id === focusActiveBlockId)
    if (activeStillExists && currentSelection !== focusActiveBlockId) {
      setSelectedId(focusActiveBlockId)
    }
    setFocusMode(false)
    setCenterTab(focusEntryTabRef.current)
  }, [finalizeUndoGroup, focusActiveBlockId, setSelectedId])

  const activateFocusBlock = useCallback((blockId: string) => {
    if (!useDraftStore.getState().blocks.some((block) => block.id === blockId)) return
    const activeElement = document.activeElement
    if (activeElement instanceof HTMLElement) activeElement.blur()
    finalizeUndoGroup()
    setFocusActiveBlockId(blockId)
    focusEditorBlock(blockId)
  }, [finalizeUndoGroup])

  useEffect(() => {
    if (focusDraftIdRef.current === draftId) return
    focusDraftIdRef.current = draftId
    setFocusMode(false)
    setFocusActiveBlockId(null)
  }, [draftId])

  useEffect(() => {
    if (!focusMode) return
    if (blocks.length === 0) {
      setFocusActiveBlockId(null)
      return
    }
    if (!blocks.some((block) => block.id === focusActiveBlockId)) {
      setFocusActiveBlockId(blocks[0].id)
    }
  }, [blocks, focusActiveBlockId, focusMode])

  useEffect(() => subscribeToEditorNavigation(() => setCenterTab("editor")), [])
  const [previewOpen, setPreviewOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const signupUpgradeShownRef = useRef(false)
  const [hasUnviewedCompile, setHasUnviewedCompile] = useState(false)
  const [importDialogOpen, setImportDialogOpen] = useState(false)
  const importDialogRef = useRef<{
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  } | null>(null)
  const [pdfImport, setPdfImport] = useState<{ file: File; result: DocumentImportResult } | null>(null)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)
  const [customTemplates, setCustomTemplates] = useState<TemplateDefinition[]>([])

  const openSignupUpgrade = useCallback(() => {
    if (signupUpgradeShownRef.current || !consumeNewSignupPending()) return
    signupUpgradeShownRef.current = true
    setShowUpgradeDialog("signup")
  }, [])

  // If the new account had already completed the local tour before signing
  // up, there is no tour callback to wait for. Show the offer on first render.
  useEffect(() => {
    if (isLoaded && !loading && userPlan !== "anonymous" && isTourCompleted() && hasNewSignupPending()) {
      openSignupUpgrade()
    }
  }, [isLoaded, loading, openSignupUpgrade, userPlan])

  const openTemplatePicker = () => {
    loadCustomTemplates().then(setCustomTemplates).catch((err) => {
      logger.warn(`[new] loadCustomTemplates (picker) failed: ${err instanceof Error ? err.message : String(err)}`)
    })
    setTemplatePickerOpen(true)
  }


  const [agentStatus, setAgentStatus] = useState<"idle" | "thinking" | "waiting">("idle")
  const setAgentStatusWrapped = (status: "idle" | "thinking" | "waiting" | "compiling") => {
    setAgentStatus(status === "compiling" ? "thinking" : status)
  }
  const [showBlocksOverlay, setShowBlocksOverlay] = useState(false)
  const [mobileBlocksOpen, setMobileBlocksOpen] = useState(false)
  const [hasUnviewedBlocks, setHasUnviewedBlocks] = useState(false)
  const [hasUnviewedAgentMessage, setHasUnviewedAgentMessage] = useState(false)
  const [hasUnviewedEditorSelection, setHasUnviewedEditorSelection] = useState(false)
  const lastBlocksRef = useRef(blocks)
  const agentUpdateStartRef = useRef(0)
  const lastSelectedIdRef = useRef(selectedId)
  const prevAgentStatusRef = useRef(agentStatus)

  const syncAgentBadge = (unviewed: boolean) => {
    if (!isDesktopEnv()) return
    void invoke("set_agent_badge", { count: unviewed ? 1 : 0 }).catch((err: unknown) => {
      logger.warn(`[new] agent badge sync failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  useEffect(() => {
    if (selectedId !== lastSelectedIdRef.current) {
      lastSelectedIdRef.current = selectedId
      if (centerTab === "agent") {
        setHasUnviewedEditorSelection(true)
      }
    }
  }, [selectedId, centerTab])

  useEffect(() => {
    if (blocks !== lastBlocksRef.current) {
      lastBlocksRef.current = blocks
      if (agentStatus === "thinking") {
        setShowBlocksOverlay(true)
        agentUpdateStartRef.current = Date.now()
        if (!mobileBlocksOpen) {
          setHasUnviewedBlocks(true)
        }
      }
    }
  }, [blocks, agentStatus, mobileBlocksOpen])

  useEffect(() => {
    const wasThinking = prevAgentStatusRef.current === "thinking"
    const isFinished = agentStatus === "idle" || agentStatus === "waiting"
    if (wasThinking && isFinished && centerTab !== "agent") {
      setHasUnviewedAgentMessage(true)
      syncAgentBadge(true)
      if (isDesktopEnv()) {
        void invoke("notify", {
          title: "Underleaf Agent",
          body: "Your document update is ready.",
        }).catch((err: unknown) => {
          logger.warn(`[new] agent notification failed: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }
    prevAgentStatusRef.current = agentStatus
  }, [agentStatus, centerTab])

  useEffect(() => {
    if (showBlocksOverlay && agentStatus !== "thinking") {
      const elapsed = Date.now() - agentUpdateStartRef.current
      const remaining = Math.max(500 - elapsed, 0)
      const timer = setTimeout(() => setShowBlocksOverlay(false), remaining)
      return () => clearTimeout(timer)
    }
  }, [showBlocksOverlay, agentStatus])

  useEffect(() => {
    if (!pdfOptions.showAgentTab && centerTab === "agent") {
      setCenterTab("editor")
    }
  }, [pdfOptions.showAgentTab, centerTab])

  useEffect(() => {
    if (!isLoaded) return
    try {
      const stored = localStorage.getItem(`underleaf:centerTab:${draftId}`)
      if (stored === "editor" || stored === "agent") {
        setCenterTab(stored)
      }
    } catch (err) {
      logger.warn("[new] localStorage read failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "localStorage_read_centerTab" })
    }
  }, [isLoaded, draftId])

  useEffect(() => {
    if (!isLoaded) return
    try {
      localStorage.setItem(`underleaf:centerTab:${draftId}`, centerTab)
    } catch (err) {
      logger.warn("[new] localStorage write failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "localStorage_write_centerTab" })
    }
  }, [centerTab, draftId, isLoaded])

  useEffect(() => {
    loadCustomTemplates().then(setCustomTemplates).catch((err) => {
      logger.warn(`[new] loadCustomTemplates failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "loadCustomTemplates" })
    })
  }, [])





  const openImportDialogRef = useRef<((params: {
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  }) => void) | null>(null)
  const handleImportPdfRef = useRef<((file: File) => Promise<void>) | null>(null)
  const handleImportDocxRef = useRef<((file: File) => Promise<void>) | null>(null)

  const compile = useCompile()
  const exportDocx = useExportDocx()
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))

  useEffect(() => {
    useCompileStore.getState().setIsCompiling(compile.isPending || agentStatus === "thinking")
  }, [compile.isPending, agentStatus])

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnterBlocks = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      setIsDraggingFile(true)
    }
  }

  const handleDragLeaveBlocks = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDraggingFile(false)
    fileDropIndexRef.current = null
    setFileDropIndex(null)
  }

  const computeDropIndex = (e: React.DragEvent): { displayIndex: number; realIndex: number } => {
    const blockElements = e.currentTarget.querySelectorAll("[data-block-id]")
    const mouseY = e.clientY

    let displayIndex = blockElements.length
    for (let i = 0; i < blockElements.length; i++) {
      const rect = blockElements[i].getBoundingClientRect()
      if (mouseY < rect.top + rect.height / 2) {
        displayIndex = i
        break
      }
    }

    const displayedBlocks = blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks
    const realBlockId = displayedBlocks[displayIndex]?.id
    const foundIndex = realBlockId ? blocks.findIndex((b: Block) => b.id === realBlockId) : -1
    return { displayIndex, realIndex: foundIndex >= 0 ? foundIndex : blocks.length }
  }

  const handleDragOverBlocks = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("text/plain")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"

      const { displayIndex, realIndex } = computeDropIndex(e)
      fileDropIndexRef.current = realIndex
      setFileDropIndex(displayIndex)
    }
  }

  const generateImagePreviews = async (targets: Array<{ id: string; file: File }>, concurrency = 4) => {
    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, targets.length) }, async () => {
      while (cursor < targets.length) {
        const target = targets[cursor]
        cursor += 1
        try {
          const result = await createImagePreview(target.file)
          useDraftStore.getState().setBlocks((prev) =>
            prev.map((b) =>
              b.id === target.id && b.type === "image" && !(b.data as ImageBlockData).imageUrl
                ? { ...b, data: { ...b.data, ...result } } as Block
                : b,
            ),
          )
        } catch (err) {
          logger.warn(`[new] preview generation failed for ${target.id}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    })
    await Promise.all(workers)
  }

  const processImageFiles = async (files: File[], index?: number | null) => {
    const imageUploads: Array<{ id: string; file: File }> = []
    const newBlocks: Block[] = []
    const errors: string[] = []

    for (const originalFile of files) {
      const file = originalFile
      const error = validateImageFile(file)
      if (error) {
        errors.push(`${file.name}: ${error}`)
        continue
      }
      try {
        await assertImageDecodable(file)
      } catch (err) {
        errors.push(err instanceof Error && err.message ? err.message : `${file.name}: could not be opened`)
        continue
      }
      const id = crypto.randomUUID()
      const imgName = file.name.replace(/\.[^.]+$/, "")
      newBlocks.push({ id, type: "image" as const, data: { file, preview: "", caption: "", width: "100%" }, name: imgName })
      imageUploads.push({ id, file })
      Analytics.imageUploaded()

      const { enrichImageBlock } = await import("@/lib/ocr")
      enrichImageBlock(file, Boolean(userRef.current && userRef.current.plan !== "anonymous")).then((meta) => {
        if (meta.description || meta.ocrText) {
          setBlocks((prev) => prev.map((b) => b.id === id && b.type === "image" ? { ...b, data: { ...b.data, ...meta } } as Block : b))
        }
      }).catch((err) => {
        logger.warn(`[new] enrichImageBlock failed: ${err instanceof Error ? err.message : String(err)}`)
      })
    }

    if (newBlocks.length === 0) {
      toast.error(errors[0] || "Could not process image(s)")
      return
    }

    if (!canAddImages(blocks, newBlocks.length)) return

    pushUndo()
    setBlocks((prev) => {
      const idx = index !== undefined && index !== null ? Math.min(index, prev.length) : prev.length
      const result = [...prev]
      result.splice(idx, 0, ...newBlocks)
      return result
    })
    setSelectedId(newBlocks[0].id)
    if (errors.length > 0) toast.error(`${errors.length} file(s) skipped: ${errors[0]}`)

    void generateImagePreviews(imageUploads)

    if (imageUploads.length > 0) {
      const toastId = toast.loading(`Uploading ${imageUploads.length} image(s)...`)
      const setProgress = useUploadStore.getState().setProgress
      const setStatus = useUploadStore.getState().setStatus
      const results = await Promise.allSettled(
        imageUploads.map(async ({ id, file }) => {
          setStatus(id, "compressing")
          try {
            const result = await uploadWithRetry(id, file, {
              type: "draft-image",
              draftId,
              compress: true,
              onProgress: (pct) => setProgress(id, pct),
            })
            const store = useDraftStore.getState()
            const current = store.blocks.find((b) => b.id === id && b.type === "image")
            const oldPreview = (current?.data as ImageBlockData | undefined)?.preview
            const updatedBlocks = store.blocks.map((b) =>
              b.id === id && b.type === "image"
                ? { ...b, data: { ...b.data, imageUrl: result.url, contentType: result.contentType, file: null, preview: "" } } as Block
                : b,
            )
            store.setBlocks(updatedBlocks)
            releasePreviewUrl(oldPreview)
            setStatus(id, "done")
            return result
          } catch (err) {
            setStatus(id, "error", err instanceof Error ? err.message : String(err))
            throw err
          }
        }),
      )
      toast.dismiss(toastId)
      useUploadStore.getState().clearCompleted()
      const succeeded = results.filter(r => r.status === "fulfilled").length
      const failed = results.filter(r => r.status === "rejected").length
      if (failed === 0 && succeeded > 0) {
        toast.success(`${succeeded} image(s) uploaded`)
        await saveNow()
      } else if (failed > 0) {
        toast.error(`${failed} image(s) failed to upload, ${succeeded} succeeded. You can re-drop or re-paste them.`)
      }
    }
  }

  const handleDropOnBlocks = async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDraggingFile(false)
    let dropIdx = fileDropIndexRef.current
    if (dropIdx === null) {
      dropIdx = computeDropIndex(e).realIndex
    }
    fileDropIndexRef.current = null
    setFileDropIndex(null)

    const blockTypeFromDock = e.dataTransfer.getData("text/plain")
    if (blockTypeFromDock && ALL_BLOCK_TYPES.includes(blockTypeFromDock as BlockType)) {
      const type = blockTypeFromDock as BlockType
      if (!canAddBlocks(blocks, 1)) return
      if (type === "image" && !canAddImages(blocks, 1)) return
      pushUndo()
      const newId = crypto.randomUUID()
      const defaults = blockDefaults[type as keyof BlockDefaultsMap] as Record<string, unknown> | undefined
      const data = defaults ? { ...getDefaultData(type), ...defaults } : getDefaultData(type)
      const newBlock: Block = { id: newId, type, data, name: getDefaultBlockName(type) }
      setBlocks((prev) => {
        const idx = Math.min(dropIdx, prev.length)
        const result = [...prev]
        result.splice(idx, 0, newBlock)
        return result
      })
      setSelectedId(newId)
      Analytics.blockAdded(type, blocks.length + 1)
      return
    }

    const files = Array.from(e.dataTransfer.files)
    const underleafFiles = files.filter((f) => f.name.endsWith(".underleaf"))
    if (underleafFiles.length > 0) {
      const file = underleafFiles[0]
      const result = await importFromUnderleafFile(file)
      if ("error" in result) {
        toast.error(result.error)
        return
      }
      const newBlocks = result.blocks
      const fileName = file.name
      const summary = `${newBlocks.length} block(s) · "${result.title}"`
      openImportDialogRef.current?.({
        fileName,
        fileType: "underleaf",
        summary,
        onNewDraft: async () => {
          const newId = crypto.randomUUID()
          const storage = getStorage()
          await storage.save(newId, result.title, result.pdfOptions, newBlocks, null, result.template, undefined)
          await navigate({ to: "/new", search: { draft: newId } })
          toast.success(`Imported "${result.title}"`)
        },
        onAppend: () => {
          pushUndo()
          setBlocks((prev) => {
            if (!canAddBlocks(prev, newBlocks.length)) return prev
            const imageCount = newBlocks.filter(b => b.type === "image").length
            if (imageCount > 0 && !canAddImages(prev, imageCount)) return prev
            const idx = Math.min(dropIdx, prev.length)
            const result = [...prev]
            result.splice(idx, 0, ...newBlocks)
            return result
          })
          setSelectedId(newBlocks[0]?.id)
          toast.success(`Appended ${newBlocks.length} block(s) from "${fileName}"`)
        },
      })
      return
    }
    const pdfFiles = files.filter((f) => f.type === "application/pdf" || f.name.endsWith(".pdf"))
    if (pdfFiles.length > 0) {
      await handleImportPdfRef.current?.(pdfFiles[0])
      return
    }
    const docxFiles = files.filter((f) =>
      f.name.endsWith(".docx")
    )
    if (docxFiles.length > 0) {
      await handleImportDocxRef.current?.(docxFiles[0])
      return
    }
    const newBlocks: Block[] = []
    const errors: string[] = []

    const codeFiles = files.filter((f) => isCodeFile(f))
    for (const file of codeFiles) {
      if (file.size > 1024 * 1024) {
        errors.push(`${file.name}: File must be smaller than 1MB`)
        continue
      }
      try {
        const code = await file.text()
        const ext = file.name.split(".").pop()?.toLowerCase() || ""
        const language = EXTENSION_TO_LANGUAGE[ext] || ext
        const id = crypto.randomUUID()
        const name = file.name.replace(/\.[^.]+$/, "")
        newBlocks.push({ id, type: "code" as const, data: { language, code }, name })
      } catch (err) {
        logger.warn("[new] file read failed", { error: err instanceof Error ? err.message : String(err), fileName: file.name })
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "fileRead", fileName: file.name })
        errors.push(`${file.name}: Failed to read file`)
      }
    }

    const imageFiles = files.filter((f) => isImageFile(f))
    if (imageFiles.length > 0) {
      await processImageFiles(imageFiles, dropIdx)
    }

    if (newBlocks.length === 0 && imageFiles.length === 0) {
      toast.error(errors[0] || "Drop code, image, PDF, Word, or .underleaf files only")
      return
    }
    if (newBlocks.length === 0) return
    pushUndo()
    setBlocks((prev) => {
      if (!canAddBlocks(prev, newBlocks.length)) return prev
      const idx = Math.min(dropIdx, prev.length)
      const result = [...prev]
      result.splice(idx, 0, ...newBlocks)
      return result
    })
    setSelectedId(newBlocks[0].id)
    if (errors.length > 0) {
      toast.error(`${errors.length} file(s) skipped: ${errors[0]}`)
    }
  }

  const handleDragStart = (event: DragStartEvent) => {
    const id = event.active.id.toString()
    setActiveId(id)
    if (selectedIds.includes(id) && selectedIds.length > 1) {
      setMultiDragBlockIds(new Set(selectedIds))
    } else {
      setMultiDragBlockIds(new Set())
    }
  }

  const handleDragCancel = () => {
    setActiveId(null)
    setMultiDragBlockIds(new Set())
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = event
    if (!over) return

    const activeIdStr = active.id.toString()
    const overId = over.id.toString()

    if (multiDragBlockIds.size > 0) {
      const idsToMove = new Set(multiDragBlockIds)
      idsToMove.add(activeIdStr)
      setMultiDragBlockIds(new Set())
      pushUndo()
      setBlocks((prev) => reorderMultiBlocks(prev, idsToMove, overId))
      Analytics.blockReordered(blocks.length)
      return
    }

    if (activeIdStr === overId) return

    pushUndo()
    setBlocks((prev) => reorderSingleBlock(prev, activeIdStr, overId))
    Analytics.blockReordered(blocks.length)
  }

  const updateBlock = (id: string, data: Record<string, unknown>) => {
    pushUndoDebounced()
    setBlocks((prev) => updateBlockData(prev, id, data))
  }

  const renameBlock = (id: string, name: string) => {
    pushUndo()
    setBlocks((prev) => prev.map((b) => b.id === id ? { ...b, name } : b))
  }

  const removeBlocks = (ids: string[]) => {
    const idSet = new Set(ids)
    if (idSet.size === 0) return
    pushUndo()
    const removed = blocks.filter((b) => idSet.has(b.id))
    setSelectedId((prev) => (prev && idSet.has(prev) ? null : prev))
    setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)))
    setBlocks((prev) => removeBlocksById(prev, idSet))
    for (const block of removed) {
      Analytics.blockRemoved(block.type, blocks.length - removed.length)
      if (isDesktopEnv() && block.type === "code") {
        invoke("cleanup_code_block", { blockId: block.id, draftTitle: title, blockName: block.name ?? "" }).catch((err) => {
          logger.warn(`[new] cleanup_code_block failed for ${block.id}: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }
  }

  const requestDeleteBlocks = (ids: string[] = selectedIds) => {
    const existing = [...new Set(ids.filter((id) => blocks.some((b) => b.id === id)))]
    if (existing.length === 0) return
    setDeleteTargetIds(existing)
  }

  const confirmDeleteBlocks = () => {
    if (!deleteTargetIds) return
    const ids = deleteTargetIds
    setDeleteTargetIds(null)
    if (focusMode && focusActiveBlockId && ids.includes(focusActiveBlockId)) {
      const liveBlocks = useDraftStore.getState().blocks
      const removedIds = new Set(ids)
      const activeIndex = liveBlocks.findIndex((block) => block.id === focusActiveBlockId)
      const next = liveBlocks.slice(Math.max(activeIndex + 1, 0)).find((block) => !removedIds.has(block.id))
        ?? liveBlocks.slice(0, Math.max(activeIndex, 0)).reverse().find((block) => !removedIds.has(block.id))
        ?? null
      setFocusActiveBlockId(next?.id ?? null)
    }
    removeBlocks(ids)
  }

  function cloneBlockData(data: Block["data"], type: BlockType): Block["data"] {
    if (type === "image") {
      return { ...data as ImageBlockData, preview: "" } as Block["data"]
    }
    if (type === "barchart") {
      const bc = data as BarChartBlockData
      return { ...bc, datasets: bc.datasets.map((d) => ({ ...d, data: [...d.data] })) } as Block["data"]
    }
    return { ...data } as Block["data"]
  }

  const duplicateBlocks = (ids: string[], selectCopies = true): string[] => {
    const currentBlocks = useDraftStore.getState().blocks
    const targets = ids
      .map((id) => findBlockById(currentBlocks, id))
      .filter((b): b is Block => Boolean(b))
    if (targets.length === 0) return []
    if (!canAddBlocks(currentBlocks, targets.length)) return []
    const imageTargets = targets.filter((t) => t.type === "image").length
    if (imageTargets > 0 && !canAddImages(currentBlocks, imageTargets)) return []
    pushUndo()
    const copies: Block[] = targets.map((t) => ({
      id: crypto.randomUUID(),
      type: t.type,
      name: t.name ? `${t.name} (copy)` : undefined,
      data: cloneBlockData(t.data, t.type),
    }))
    const copyIds = copies.map((c) => c.id)
    setBlocks((prev) => {
      const copyByOriginalId = new Map(targets.map((t, i) => [t.id, copies[i]]))
      const result = [...prev]
      for (let i = prev.length - 1; i >= 0; i--) {
        const copy = copyByOriginalId.get(prev[i].id)
        if (copy) result.splice(i + 1, 0, copy)
      }
      const missingOriginals = targets.filter((t) => !prev.some((b) => b.id === t.id))
      for (const t of missingOriginals) {
        result.push(copyByOriginalId.get(t.id)!)
      }
      return result
    })
    if (selectCopies) {
      setSelectedId(copyIds[copyIds.length - 1])
      setSelectedIds(copyIds)
    }
    for (const t of targets) {
      Analytics.blockAdded(t.type, currentBlocks.length + targets.length)
    }
    window.dispatchEvent(new Event(TOUR_BLOCK_ADDED_EVENT))
    return copyIds
  }

  const addBlock = (type: BlockType, selectBlock = true): string | null => {
    const currentBlocks = useDraftStore.getState().blocks
    if (!canAddBlocks(currentBlocks, 1)) return null
    if (type === "image" && !canAddImages(currentBlocks, 1)) return null
    pushUndo()
    const id = crypto.randomUUID()
    const defaults = blockDefaults[type as keyof BlockDefaultsMap] as Record<string, unknown> | undefined
    const data = defaults ? { ...getDefaultData(type), ...defaults } : getDefaultData(type)
    useDraftStore.getState().setBlocks([...currentBlocks, { id, type, data, name: getDefaultBlockName(type) }])
    if (selectBlock) setSelectedId(id)
    Analytics.blockAdded(type, currentBlocks.length + 1)
    window.dispatchEvent(new Event(TOUR_BLOCK_ADDED_EVENT))
    return id
  }

  const toggleBlocksDisabled = (ids: string[]) => {
    if (ids.length === 0) return
    pushUndo()
    const idSet = new Set(ids)
    setBlocks((prev) => prev.map((b) => (idSet.has(b.id) ? { ...b, disabled: !b.disabled } : b)))
  }

  const moveBlocksToTopFor = (id: string) => {
    const ids = new Set(selectionFor(id))
    if (ids.size === 0) return
    pushUndo()
    setBlocks((prev) => moveBlocksToTopOperation(prev, ids))
  }

  const moveBlocksToBottomFor = (id: string) => {
    const ids = new Set(selectionFor(id))
    if (ids.size === 0) return
    pushUndo()
    setBlocks((prev) => moveBlocksToBottomOperation(prev, ids))
  }

  const canInsertBlockAt = (id: string, type: BlockType): boolean => {
    const currentBlocks = useDraftStore.getState().blocks
    return currentBlocks.some((block) => block.id === id)
      && currentBlocks.length < getBlockLimit()
      && (
        type !== "image"
        || userPlan === "premium"
        || countImages(currentBlocks) < getImageLimitForPlan(userPlan)
      )
  }

  const insertBlockAt = (id: string, type: BlockType, offset: number, selectBlock = true): string | null => {
    const currentBlocks = useDraftStore.getState().blocks
    if (!currentBlocks.some((block) => block.id === id)) return null
    if (!canAddBlocks(currentBlocks, 1)) return null
    if (type === "image" && !canAddImages(currentBlocks, 1)) return null
    pushUndo()
    const newId = crypto.randomUUID()
    const defaults = blockDefaults[type as keyof BlockDefaultsMap] as Record<string, unknown> | undefined
    const data = defaults ? { ...getDefaultData(type), ...defaults } : getDefaultData(type)
    const newBlock: Block = { id: newId, type, data, name: getDefaultBlockName(type) }
    useDraftStore.getState().setBlocks(insertBlockAtOperation(currentBlocks, id, newBlock, offset))
    if (selectBlock) {
      setSelectedId(newId)
      setSelectedIds([])
      setSelectionMode(false)
    }
    Analytics.blockAdded(type, currentBlocks.length + 1)
    window.dispatchEvent(new Event(TOUR_BLOCK_ADDED_EVENT))
    return newId
  }

  const insertBlockAbove = (id: string) => {
    insertBlockAt(id, "section", 0)
  }

  const insertBlockBelow = (id: string) => {
    insertBlockAt(id, "section", 1)
  }

  const selectionFor = (id: string): string[] => {
    return selectedIds.includes(id) ? selectedIds : [id]
  }

  const toggleBlockInSelection = (id: string, makeFocused: boolean) => {
    const togglingOn = !selectedIds.includes(id)
    const next = togglingOn ? [...selectedIds, id] : selectedIds.filter((x) => x !== id)
    setSelectedIds(next)
    if (makeFocused && togglingOn) {
      setSelectedId(id)
    } else if (!togglingOn && selectedId === id) {
      setSelectedId(next.length > 0 ? next[next.length - 1] : null)
    }
  }

  const toggleCheck = (id: string) => {
    toggleBlockInSelection(id, false)
  }

  const handleSelectAll = () => {
    setSelectionMode(true)
    setSelectedIds(blocks.map((b) => b.id))
  }

  const handleDeselectAll = () => {
    setSelectedIds([])
    setSelectionMode(false)
  }

  const handleStartSelection = () => {
    setSelectionMode(true)
    setSelectedIds([])
  }

  const handleBlockMenuOpen = (id: string) => {
    if (!selectionMode && !selectedIds.includes(id)) {
      setSelectedIds([id])
      setSelectedId(id)
    }
  }

  const handleBlockClick = (e: React.MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || selectionMode) {
      toggleBlockInSelection(id, true)
    } else {
      setSelectedIds([id])
      setSelectedId(id)
    }
  }

  const handleLeftResizeStart = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    let currentWidth = leftPanelWidth

    const onMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startX
      currentWidth = Math.max(240, Math.min(window.innerWidth * 0.35, leftPanelWidth + delta))
      setLeftPanelWidth(currentWidth)
    }

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
      try { localStorage.setItem("panel-left-width", String(currentWidth)) } catch {}
    }

    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  const handleRightResizeStart = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    let currentWidth = rightPanelWidth

    const onMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - startX
      currentWidth = Math.max(360, Math.min(window.innerWidth * 0.45, rightPanelWidth - delta))
      setRightPanelWidth(currentWidth)
    }

    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
      try { localStorage.setItem("panel-right-width", String(currentWidth)) } catch {}
    }

    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  const validateBlocksFn = () => {
    return validateBlocks(blocks, pdfOptions.enforceMandatory)
  }

  const lastValidationRef = useRef<{ errors: Record<string, string>; blocks: Block[]; enforce: boolean } | null>(null)

  const validationErrors = useMemo(() => {
    const last = lastValidationRef.current
    if (!last || last.enforce !== pdfOptions.enforceMandatory) {
      const errors = validateBlocksFn().errors
      lastValidationRef.current = { errors, blocks, enforce: pdfOptions.enforceMandatory }
      return errors
    }
    const changed = diffBlockIds(last.blocks, blocks)
    if (changed.size === 0) return { ...last.errors }
    const errors = { ...last.errors }
    for (const id of changed) delete errors[id]
    const partial = validateBlocks(blocks.filter((b) => changed.has(b.id)), pdfOptions.enforceMandatory).errors
    Object.assign(errors, partial)
    lastValidationRef.current = { errors, blocks, enforce: pdfOptions.enforceMandatory }
    return errors
  }, [blocks, pdfOptions.enforceMandatory])

  const culpritIds = useMemo(() => new Set(culprits?.map(c => c.blockId) ?? []), [culprits])

  const lastModifiedRef = useRef<{ blocks: Block[]; modified: Set<string> } | null>(null)

  const modifiedBlocks = useMemo(() => {
    const hashes = lastCompiledBlockHashesRef.current
    if (hashes.size === 0) return new Set<string>()
    const last = lastModifiedRef.current
    if (last) {
      const changed = diffBlockIds(last.blocks, blocks)
      if (changed.size === 0) return new Set(last.modified)
      const modified = new Set(last.modified)
      for (const id of changed) {
        const b = blocks.find((x) => x.id === id)
        if (!b || !hashes.has(b.id)) {
          modified.delete(id)
          continue
        }
        const hash = JSON.stringify({ data: { ...b.data, file: undefined, preview: undefined }, disabled: b.disabled })
        if (hashes.get(b.id) === hash) modified.delete(id)
        else modified.add(id)
      }
      lastModifiedRef.current = { blocks, modified }
      return modified
    }
    const modified = new Set<string>()
    for (const b of blocks) {
      const hash = JSON.stringify({ data: { ...b.data, file: undefined, preview: undefined }, disabled: b.disabled })
      if (hashes.get(b.id) !== hash) modified.add(b.id)
    }
    lastModifiedRef.current = { blocks, modified }
    return modified
  }, [blocks])

  const compilePdf = async (overridePdfOptions?: PdfOptions, overrideTitle?: string) => {
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    const compilePdfOptions = overridePdfOptions ?? pdfOptions
    const compileTitle = overrideTitle ?? title
    useCompileStore.getState().setError(null)
    useCompileStore.getState().setCulprits(null)
    try {
      const result = await compile.mutateAsync({ title: compileTitle, blocks, pdfOptions: compilePdfOptions, variables, signal: controller.signal })
      useCompileStore.getState().setCompileDiagnostics(result.diagnostics)
      useCompileStore.getState().setCompileElapsedMs(result.elapsedMs)
      useCompileStore.getState().setPdfBlob(result.pdf)
      getStorage().saveVersionSnapshot(draftId, compileTitle, blocks, selectedId, compilePdfOptions)
      recordCompiledHashes(blocks)
      return result.pdf
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err
      }
      if (err instanceof CompileError) {
        useCompileStore.getState().setCompileDiagnostics(err.diagnostics)
        useCompileStore.getState().setCompileElapsedMs(err.elapsedMs)
      }
      throw err
    }
  }

  const autoTitleIfNeeded = async (): Promise<string> => {
    if (!user || !isDefaultTitle(title)) return title
    autoTitlePendingRef.current = true
    try {
      const generated = await maybeAutoTitle(blocks)
      if (generated) {
        setTitle(generated)
        Analytics.autoTitleGenerated()
        toast.success(`Auto-generated title: "${generated}"`)
        return generated
      }
      return title
    } finally {
      autoTitlePendingRef.current = false
    }
  }

  const handleAgentComplete = async (latestBlocks: Block[], latestTitle: string, latestPdfOptions: PdfOptions) => {
    useCompileStore.getState().incrementCompileKey()
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    useCompileStore.getState().setError(null)
    try {
      const result = await compile.mutateAsync({ title: latestTitle, blocks: latestBlocks, pdfOptions: latestPdfOptions, variables, signal: controller.signal })
      useCompileStore.getState().setCompileDiagnostics(result.diagnostics)
      useCompileStore.getState().setCompileElapsedMs(result.elapsedMs)
      useCompileStore.getState().setPdfBlob(result.pdf)
      getStorage().saveVersionSnapshot(draftId, latestTitle, latestBlocks, selectedId, latestPdfOptions)
      recordCompiledHashes(latestBlocks)
      return { success: true }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { success: false, error: "Compilation aborted" }
      }
      if (err instanceof CompileError) {
        useCompileStore.getState().setCompileDiagnostics(err.diagnostics)
        useCompileStore.getState().setCompileElapsedMs(err.elapsedMs)
      }
      const message = err instanceof CompileError ? err.message : ((err as Error)?.message || "Compilation failed")
      const details = err instanceof CompileError ? err.details : undefined
      const fullError = details || message
      useCompileStore.getState().setError(fullError)
      return {
        success: false,
        error: fullError,
        sourceMap: err instanceof CompileError ? err.sourceMap : undefined,
        diagnostics: err instanceof CompileError ? err.diagnostics : [],
      }
    }
  }

  const handleCompile = async () => {
    if (compile.isPending) {
      handleAbortCompile()
      return
    }
    if (autoTitlePendingRef.current) {
      toast.info("Generating a document title…")
      return
    }
    if (hasUploadingImages(useUploadStore.getState().uploads)) {
      toast.error("Please wait for images to finish uploading")
      return
    }
    const effectiveTitle = await autoTitleIfNeeded()
    useCompileStore.getState().incrementCompileKey()
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data. Check the highlighted blocks.")
      return
    }
    const pdfErrors = validatePdfOptions(pdfOptions)
    if (Object.keys(pdfErrors).length > 0) {
      toast.error(`PDF settings error: ${Object.values(pdfErrors)[0]}`)
      return
    }
    if (!effectiveTitle.trim()) {
      toast.error("Document title is required")
      return
    }
    const hasLocalImages = blocks.some(b => !b.disabled && b.type === "image" && (b.data as ImageBlockData | undefined)?.file && !(b.data as ImageBlockData | undefined)?.imageUrl)
    if (hasLocalImages) {
      toast.error("Upload images before compiling")
      return
    }
    Analytics.compileStarted()
    window.dispatchEvent(new Event(TOUR_COMPILE_EVENT))
    const start = performance.now()
    try {
      await compilePdf(undefined, effectiveTitle)
      pendingUserCompileRef.current = useCompileStore.getState().pdfUrl
      Analytics.compileSucceeded(performance.now() - start)
      if (!previewOpen && !(isWide && showPdfPreview)) {
        setHasUnviewedCompile(true)
      }
    } catch (err: any) {
      pendingUserCompileRef.current = null
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      // Engine/network and timeout failures are not content problems — skip
      // the per-block diagnosis pass (which recompiles) and surface the
      // friendly message directly.
      if (err instanceof CompileError && (err.kind === "timeout" || err.kind === "internal" || err.kind === "engine")) {
        useCompileStore.getState().setError(details || message)
        useCompileStore.getState().setCulprits(null)
        return
      }

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const sourceMap = err instanceof CompileError ? err.sourceMap : undefined
        const diagnostics = err instanceof CompileError ? err.diagnostics : []
        const diagnosis = await diagnoseCompilationErrors(blocks, title, pdfOptions, sourceMap, diagnostics)

        if (diagnosis.nonBlockError) {
          useCompileStore.getState().setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          useCompileStore.getState().setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          useCompileStore.getState().setCulprits(diagnosis.culprits)
          useCompileStore.getState().setError(details || message)
        } else {
          useCompileStore.getState().setError(details || message)
          useCompileStore.getState().setCulprits(null)
        }
      } catch (diagErr) {
        logger.warn("[new] compile diagnostics failed", { error: diagErr instanceof Error ? diagErr.message : String(diagErr) })
        captureSentryException(diagErr instanceof Error ? diagErr : new Error(String(diagErr)), { context: "compileDiagnostics" })
        useCompileStore.getState().setError(details || message)
        useCompileStore.getState().setCulprits(null)
      }
    }
  }

  // Only toast when the rendered pdfUrl is exactly the one produced by this
  // user compile, so a render from an interleaved agent/fix compile (which
  // replaced the pdfUrl in the store) can never consume the pending toast.
  const handlePreviewReady = useCallback((url: string) => {
    if (!pendingUserCompileRef.current || pendingUserCompileRef.current !== url) return
    pendingUserCompileRef.current = null
    toast.success("PDF generated")
  }, [])

  const handleOpenFullSizePreview = async () => {
    if (!draftId) return
    await saveNow()
    window.open(`/preview?draft=${encodeURIComponent(draftId)}`, "_blank")
    Analytics.previewFullSizeOpened()
  }

  const handleAgentRejectChanges = (revertedBlocks: Block[], revertedTitle: string, revertedPdfOptions: PdfOptions) => {
    pushUndo()
    useCompileStore.getState().incrementCompileKey()
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller
    useCompileStore.getState().setError(null)
    useCompileStore.getState().setCulprits(null)
    compile.mutateAsync({ title: revertedTitle, blocks: revertedBlocks, pdfOptions: revertedPdfOptions, variables, signal: controller.signal })
      .then((result) => {
        useCompileStore.getState().setCompileDiagnostics(result.diagnostics)
        useCompileStore.getState().setCompileElapsedMs(result.elapsedMs)
        useCompileStore.getState().setPdfBlob(result.pdf)
        getStorage().saveVersionSnapshot(draftId, revertedTitle, revertedBlocks, selectedId, revertedPdfOptions)
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return
        if (err instanceof CompileError) {
          useCompileStore.getState().setCompileDiagnostics(err.diagnostics)
          useCompileStore.getState().setCompileElapsedMs(err.elapsedMs)
        }
      })
  }

  const handleFixWithAi = async () => {
    if (!error) return
    Analytics.aiFixRequested()
    useCompileStore.getState().setIsAiFixing(true)
    useCompileStore.getState().setProposedFixes(null)
    useCompileStore.getState().setGlobalFixError(null)
    try {
      const sanitizedBlocks = blocks.map((b) => {
        const data = { ...(b.data as Record<string, unknown>) }
        delete data.file
        delete data.preview
        return { id: b.id, type: b.type, name: b.name, data }
      })
      const res = await fetch(getApiUrl("/api/fix-with-ai"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error, culpritBlocks: culprits || [], blocks: sanitizedBlocks }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "AI fix request failed" }))
        throw new Error(err.error || "AI fix request failed")
      }
      const data = await res.json()
      if (data.globalError) {
        useCompileStore.getState().setGlobalFixError(data.globalError)
      } else if (data.fixes && data.fixes.length > 0) {
        useCompileStore.getState().setProposedFixes(data.fixes)
      } else {
        toast.info("AI couldn't determine a fix. Try reviewing the error manually.")
      }
    } catch (err: any) {
      const msg = err?.message || "AI fix request failed"
      toast.error(msg)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "aiFixRequest" })
    } finally {
      useCompileStore.getState().setIsAiFixing(false)
    }
  }

  const handleApplyFixes = () => {
    if (!proposedFixes) return
    for (const fix of proposedFixes) {
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === fix.blockId ? { ...b, data: (fix.updatedData ?? {}) as Record<string, unknown> } : b
        )
      )
    }
    useCompileStore.getState().setProposedFixes(null)
    useCompileStore.getState().setError(null)
    useCompileStore.getState().setCulprits(null)
    toast.success(`Applied ${proposedFixes.length} fix(es)`)
  }

  const handleRejectFixes = () => {
    useCompileStore.getState().setProposedFixes(null)
    useCompileStore.getState().setGlobalFixError(null)
  }

  useRegisterCommands(
    "Getting started",
    useMemo(
      () =>
        userPlan === "anonymous" || !isDesktop
          ? []
          : [
              {
                id: "replay-tour",
                label: "Replay onboarding tour",
                description: "Walk through the editor basics again",
                icon: RocketIcon,
                onSelect: () => setTourOpen(true),
              },
            ],
      [userPlan, isDesktop],
    ),
  )

  const tourCanAddBlocks = blocks.length < getBlockLimit()

  // The agent step points at the chat input, which only exists on the agent
  // tab — switch over when the step becomes active so the anchor is visible.
  const handleTourStepActive = useCallback((stepId: string) => {
    if (stepId === "agent" && pdfOptions.showAgentTab) setCenterTab("agent")
    // The pdf step anchors to the preview panel, which can be toggled away —
    // reveal it when the step becomes active so the anchor is visible. The
    // dock anchors the add-blocks step and is hidden by default on new
    // accounts, so reveal it too.
    if (stepId === "pdf" && isWide && !showPdfPreview) setShowPdfPreview(true)
    if (stepId === "dock" && !showBlockDock) setShowBlockDock(true)
  }, [isWide, pdfOptions.showAgentTab, showBlockDock, showPdfPreview])

  const handleTogglePdfPreview = () => {
    if (!isWideRef.current) return
    const store = useEditorUIStore.getState()
    const next = !store.showPdfPreview
    store.setShowPdfPreview(next)
    if (next) {
      setHasUnviewedCompile(false)
      Analytics.previewOpened()
    } else {
      Analytics.previewClosed()
    }
  }

  const handleNewDraft = (templateOrId?: string | TemplateDefinition) => {
    if (!user && recentDrafts.length >= getMaxDrafts("anonymous")) {
      Analytics.draftLimitHit()
      setShowDraftLimitDialog(true)
      return
    }
    const tid = typeof templateOrId === "object" ? templateOrId.id : templateOrId || "blank"
    Analytics.templateChanged(tid)
    createNewDraft(templateOrId)
  }

  const handleCompileAndDownload = async (compressionOverride?: { enabled: boolean; level?: number }) => {
    if (userPlan === "anonymous") {
      Analytics.downloadSignInRequired()
      setShowUpgradeSignInDialog(true)
      return
    }

    if (hasUploadingImages(useUploadStore.getState().uploads)) {
      toast.error("Please wait for images to finish uploading")
      return
    }

    if (autoTitlePendingRef.current) {
      toast.info("Generating a document title…")
      return
    }

    const effectiveTitle = await autoTitleIfNeeded()
    const effectivePdfOptions = compressionOverride
      ? { ...pdfOptions, imageCompression: compressionOverride }
      : pdfOptions

    useCompileStore.getState().incrementCompileKey()
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data")
      return
    }
    const pdfErrors = validatePdfOptions(effectivePdfOptions)
    if (Object.keys(pdfErrors).length > 0) {
      toast.error(`PDF settings error: ${Object.values(pdfErrors)[0]}`)
      return
    }
    if (!effectiveTitle.trim()) {
      toast.error("Document title is required")
      return
    }
    const hasLocalImages = blocks.some(b => !b.disabled && b.type === "image" && (b.data as ImageBlockData | undefined)?.file && !(b.data as ImageBlockData | undefined)?.imageUrl)
    if (hasLocalImages) {
      toast.error("Upload images before compiling")
      return
    }
    Analytics.compileStarted()
    window.dispatchEvent(new Event(TOUR_COMPILE_EVENT))
    const start = performance.now()
    if (isDesktopEnv()) {
      void invoke("set_export_progress", { active: true }).catch((err: unknown) => {
        logger.warn(`[new] export progress sync failed: ${err instanceof Error ? err.message : String(err)}`)
      })
    }
    try {
      const pdfBytes = await compilePdf(effectivePdfOptions, effectiveTitle)
      Analytics.compileSucceeded(performance.now() - start)
      Analytics.exportPdf()
      const blob = new Blob([pdfBytes], { type: "application/pdf" })
      const downloadUrl = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = downloadUrl
      a.download = `${effectiveTitle.replace(/\s+/g, "_")}.pdf`
      a.click()
      URL.revokeObjectURL(downloadUrl)
      toast.success("PDF downloaded")
      if (isDesktopEnv()) {
        void invoke("notify", {
          title: "Export complete",
          body: `PDF for "${effectiveTitle}" was downloaded.`,
        }).catch((err: unknown) => {
          logger.warn(`[new] export notification failed: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      // Engine/network and timeout failures are not content problems — skip
      // the per-block diagnosis pass (which recompiles) and surface the
      // friendly message directly.
      if (err instanceof CompileError && (err.kind === "timeout" || err.kind === "internal" || err.kind === "engine")) {
        useCompileStore.getState().setError(details || message)
        useCompileStore.getState().setCulprits(null)
        return
      }

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const sourceMap = err instanceof CompileError ? err.sourceMap : undefined
        const diagnostics = err instanceof CompileError ? err.diagnostics : []
        const diagnosis = await diagnoseCompilationErrors(blocks, title, effectivePdfOptions, sourceMap, diagnostics)

        if (diagnosis.nonBlockError) {
          useCompileStore.getState().setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          useCompileStore.getState().setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          useCompileStore.getState().setCulprits(diagnosis.culprits)
          useCompileStore.getState().setError(details || message)
        } else {
          useCompileStore.getState().setError(details || message)
          useCompileStore.getState().setCulprits(null)
        }
      } catch (diagErr) {
        logger.warn("[new] compile diagnostics failed", { error: diagErr instanceof Error ? diagErr.message : String(diagErr) })
        captureSentryException(diagErr instanceof Error ? diagErr : new Error(String(diagErr)), { context: "compileDiagnostics2" })
        useCompileStore.getState().setError(details || message)
        useCompileStore.getState().setCulprits(null)
      }
    } finally {
      if (isDesktopEnv()) {
        void invoke("set_export_progress", { active: false }).catch((err: unknown) => {
          logger.warn(`[new] export progress sync failed: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    }
  }

  const startCodeBlockRun = async (blockId: string, code: string, language: string, args: string) => {
    if (!isDesktopEnv()) return
    Analytics.codeBlockExecuted(language)
    setShowTerminal(true)
    try {
      const source = findBlockById(blocksRef.current, blockId)
      const outcome = await invoke<{ run_id: string; file_path: string; command: string }>("run_code_block", {
        blockId,
        code,
        language,
        args,
        draftTitle: title,
        blockName: source?.name ?? "",
      })
      if (typeof outcome?.run_id !== "string" || typeof outcome.command !== "string") {
        throw new Error("Code runner did not return a valid run id")
      }
      const nextState: RunState = {
        blockId,
        runId: outcome.run_id,
        command: outcome.command,
        status: "running",
      }
      const pendingResult = pendingRunResultsRef.current.get(outcome.run_id)
      if (pendingResult) {
        pendingRunResultsRef.current.delete(outcome.run_id)
        updateRunState(finishRunState(nextState, pendingResult))
      } else {
        updateRunState(nextState)
      }
    } catch (err: any) {
      toast.error(err?.toString() || "Failed to run code block")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "codeBlockRun" })
    }
  }

  const handleRunCodeBlock = async (blockId: string, code: string, language: string, args: string) => {
    if (!isDesktopEnv()) return
    const check = shouldConfirmRun(language, code)
    if (check.confirm) {
      setConfirmRun({ blockId, code, language, args, reasons: check.reasons })
      return
    }
    await startCodeBlockRun(blockId, code, language, args)
  }

  const handleConfirmRun = () => {
    if (!confirmRun) return
    const { blockId, code, language, args } = confirmRun
    setConfirmRun(null)
    void startCodeBlockRun(blockId, code, language, args)
  }

  const handleKillRun = () => {
    invoke("kill_code_run").catch((err: unknown) => {
      logger.warn(`[new] kill_code_run failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }

  const handleInsertRunOutput = (result: RunResultPayload) => {
    if (!runState) return
    if (!canAddBlocks(blocks, 1)) return
    const output = result.stdout + (result.stderr ? `\n${result.stderr}` : "")
    pushUndo()
    const newBlock: Block = {
      id: crypto.randomUUID(),
      type: "code",
      name: "Run output",
      data: { language: "plaintext", code: output.trim() === "" ? "(no output)" : output, variant: "terminal" },
    }
    setBlocks((prev) => insertBlockAtOperation(prev, runState.blockId, newBlock, 1))
    Analytics.blockAdded("code", blocks.length + 1)
    updateRunState(null)
  }

  const handleInsertRunFigures = async (result: RunResultPayload) => {
    if (!runState) return
    if (result.artifacts.length === 0) return
    if (!canAddImages(blocks, result.artifacts.length)) return
    pushUndo()
    const newBlocks: Block[] = result.artifacts.map((artifact) => ({
      id: crypto.randomUUID(),
      type: "image",
      name: artifact.name,
      data: { ...getDefaultData("image"), preview: artifact.dataUrl, filename: artifact.name } as ImageBlockData,
    }))
    setBlocks((prev) => {
      let next = prev
      newBlocks.forEach((block, index) => {
        next = insertBlockAtOperation(next, runState.blockId, block, index + 1)
      })
      return next
    })
    for (const b of newBlocks) {
      try {
        const preview = (b.data as ImageBlockData).preview
        const blob = await (await fetch(preview)).blob()
        const file = new File([blob], (b.name ?? "figure.png").replace(/[^a-zA-Z0-9._-]/g, "_") || "figure.png", {
          type: blob.type || "image/png",
        })
        await imageUpload.mutateAsync({ blockId: b.id, file, draftId })
      } catch (err) {
        logger.warn(`[new] figure upload failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    Analytics.blockAdded("image", blocks.length + newBlocks.length)
    updateRunState(null)
  }

  const finishRunState = (state: RunState, result: RunResultPayload): RunState => {
    const output = result.stdout + (result.stderr ? `\n${result.stderr}` : "")
    const outputLines = output.trim() === "" ? 0 : output.split("\n").length
    Analytics.codeBlockRunResult(result.language ?? "unknown", {
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      durationMs: result.durationMs,
      artifacts: result.artifacts.length,
      outputLines,
    })
    return { ...state, status: "done", result }
  }

  // Listen for code run results arriving from the main process.
  useEffect(() => {
    if (!isDesktopEnv()) return
    return on("run-result", (payload) => {
      const result = parseRunResult(payload)
      if (!result) return
      const current = runStateRef.current
      if (!current || current.runId !== result.run_id) {
        pendingRunResultsRef.current.set(result.run_id, result)
        return
      }
      updateRunState(finishRunState(current, result))
    })
  }, [])

  const handleExportDocx = async () => {
    if (userPlan === "anonymous") {
      setShowUpgradeSignInDialog(true)
      return
    }
    let exportCheck: Awaited<ReturnType<typeof checkDocxExport>>
    try {
      exportCheck = await checkDocxExport()
    } catch {
      toast.error("Failed to check export permissions. Please try again.")
      return
    }
    if (!exportCheck.allowed) {
      if (userPlan === "premium") {
        setShowDocxLimitDialog(true)
      } else {
        setShowUpgradeDialog("export")
      }
      return
    }
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data")
      return
    }
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    Analytics.compileStarted()
    try {
      const blob = await exportDocx.mutateAsync({ title, blocks, pdfOptions })
      Analytics.compileSucceeded(0)
      Analytics.exportDocx()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.download = `${title.replace(/\s+/g, "_")}.docx`
      a.href = url
      a.click()
      URL.revokeObjectURL(url)
      toast.success(`Word document downloaded (${exportCheck.remaining} remaining this week)`)
    } catch (err: any) {
      toast.error(err?.message || "Word export failed")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "docxExport" })
      Analytics.compileFailed("ExportError")
    }
  }

  const handleExportUnderleaf = async () => {
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    try {
      const blob = await exportToUnderleafBlob(blocks, title, pdfOptions)
      const filename = `${title.replace(/\s+/g, "_")}.underleaf`
      downloadBlob(blob, filename)
      toast.success("Document exported as .underleaf")
    } catch (err: any) {
      toast.error(err?.message || "Failed to export document")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "underleafExport" })
    }
  }

  const handleExportBlock = async (block: Block, format: "png" | "svg") => {
    if (userPlan === "anonymous") {
      Analytics.downloadSignInRequired()
      setShowUpgradeSignInDialog(true)
      return
    }
    const loadingToast = toast.loading(`Rendering ${blockLabels[block.type]} as ${format.toUpperCase()}…`)
    try {
      const result = format === "png"
        ? await exportBlockPng(block, pdfOptions, variables)
        : await exportBlockSvg(block, pdfOptions, variables)
      toast.dismiss(loadingToast)
      const blockName = (block.name || blockLabels[block.type]).replace(/\s+/g, "_")
      downloadBlob(result.blob, `${title.replace(/\s+/g, "_") || "untitled"}-${blockName}.${result.ext}`)
      Analytics.exportBlock(format, block.type)
      toast.success(`Exported as ${result.ext.toUpperCase()}`)
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.error(err?.message || "Block export failed")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "blockExport" })
    }
  }

  const handleExportMarkdown = async () => {
    if (userPlan === "anonymous") {
      Analytics.downloadSignInRequired()
      setShowUpgradeSignInDialog(true)
      return
    }
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    const loadingToast = toast.loading("Exporting Markdown…")
    try {
      const blob = await exportToMarkdownBlob(title, blocks, { pdfOptions })
      toast.dismiss(loadingToast)
      downloadBlob(blob, `${title.replace(/\s+/g, "_")}.md`)
      Analytics.exportMarkdown()
      toast.success("Markdown exported")
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.error(err?.message || "Markdown export failed")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "markdownExport" })
    }
  }

  const handleExportHtml = async () => {
    if (userPlan === "anonymous") {
      Analytics.downloadSignInRequired()
      setShowUpgradeSignInDialog(true)
      return
    }
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    const loadingToast = toast.loading("Exporting HTML…")
    try {
      const blob = await exportToHtmlBlob(title, blocks, { pdfOptions })
      toast.dismiss(loadingToast)
      downloadBlob(blob, `${title.replace(/\s+/g, "_")}.html`)
      Analytics.exportHtml()
      toast.success("HTML exported")
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.error(err?.message || "HTML export failed")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "htmlExport" })
    }
  }

  const openImportDialog = (params: {
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  }) => {
    importDialogRef.current = params
    setImportDialogOpen(true)
  }
  useEffect(() => { openImportDialogRef.current = openImportDialog }, [openImportDialog])

  const handleImportUnderleaf = async (file: File) => {
    if (!file.name.endsWith(".underleaf")) {
      toast.error("Please select a .underleaf file")
      return
    }
    try {
      const result = await importFromUnderleafFile(file)
      if ("error" in result) {
        toast.error(result.error)
        return
      }
      const newBlocks = result.blocks
      Analytics.fileImported("underleaf", newBlocks.length)
      const fileName = file.name
      const summary = `${newBlocks.length} block(s) · "${result.title}"`
      openImportDialogRef.current?.({
        fileName,
        fileType: "underleaf",
        summary,
        onNewDraft: async () => {
          const newId = crypto.randomUUID()
          const storage = getStorage()
          await storage.save(newId, result.title, result.pdfOptions, newBlocks, null, result.template, undefined)
          await navigate({ to: "/new", search: { draft: newId } })
          toast.success(`Imported "${result.title}"`)
        },
        onAppend: () => {
          pushUndo()
          setBlocks((prev) => {
            if (!canAddBlocks(prev, newBlocks.length)) return prev
            const imageCount = newBlocks.filter(b => b.type === "image").length
            if (imageCount > 0 && !canAddImages(prev, imageCount)) return prev
            return [...prev, ...newBlocks]
          })
          setSelectedId(newBlocks[0]?.id)
          toast.success(`Appended ${newBlocks.length} block(s) from "${fileName}"`)
        },
      })
    } catch (err: any) {
      toast.error(err?.message || "Failed to import .underleaf file")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "underleafImport" })
    }
  }

  const handleImportPdf = async (file: File) => {
    const loadingToast = toast.loading("Extracting structure from PDF...")
    try {
      let lastProgress = 0
      const result = await importDocument(file, {
        localOcr: true,
        onProgress: ({ stage, completed, total }) => {
          const pct = stage === "extracting" || stage === "local-ocr" ? Math.round((completed / Math.max(1, total)) * 100) : 100
          if (pct !== lastProgress) {
            lastProgress = pct
            toast.loading(`${stage === "local-ocr" ? "Recovering text locally" : "Extracting structure from PDF"}... ${pct}%`, { id: "pdf-import" })
          }
        },
      })
      toast.dismiss(loadingToast)
      toast.dismiss("pdf-import")

      if (result.items.length === 0) {
        toast.error("No content could be extracted from this PDF")
        return
      }

      setPdfImport({ file, result })
      Analytics.fileImported("pdf", result.items.length, {
        pageCount: result.totalPages,
        warningCount: result.warnings?.length ?? 0,
        durationMs: result.stats?.durationMs,
        partial: result.pages.some((page) => page.engine === "failed"),
        localOcr: true,
      })
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.dismiss("pdf-import")
      toast.error(err?.message || "Failed to import PDF")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "pdfImport" })
    }
  }
  useEffect(() => { handleImportPdfRef.current = handleImportPdf }, [handleImportPdf])

  const retryPdfImportPage = async (pageNumber: number): Promise<void> => {
    const source = pdfImport
    if (!source) throw new Error("Import session expired. Please select the file again.")
    const isAuthenticated = Boolean(userRef.current && userRef.current.plan !== "anonymous")
    if (!isAuthenticated) throw new Error("Sign in to retry a page with AI reconstruction")

    const { extractScannedPages } = await import("@/lib/pdf-import/vision")
    const vision = await extractScannedPages(source.file, {
      pageNumbers: [pageNumber],
      isAuthenticated: true,
    })
    const oldPageItems = source.result.items.filter((item) => item.page === pageNumber)
    releaseImportPreviews(oldPageItems)
    setPdfImport((current) => {
      if (!current) return current
      return { ...current, result: mergeCloudOcrResult(current.result, vision, [pageNumber]) }
    })
  }

  const requestCloudOcr = async (pageNumbers: number[]): Promise<void> => {
    const source = pdfImport
    if (!source || source.result.source !== "pdf") return
    const isAuthenticated = Boolean(userRef.current && userRef.current.plan !== "anonymous")
    if (!isAuthenticated) throw new Error("Sign in to use cloud OCR")
    const { extractScannedPages } = await import("@/lib/pdf-import/vision")
    const cloud = await extractScannedPages(source.file, { pageNumbers, isAuthenticated: true })
    setPdfImport((current) => current ? { ...current, result: mergeCloudOcrResult(current.result, cloud, pageNumbers) } : current)
  }

  const applyPdfImport = async (items: ImportItem[], mode: "new" | "append", options: { insertPageBreaks: boolean }) => {
    const source = pdfImport
    if (!source) throw new Error("Import session expired. Please select the file again.")
    const newBlocks = importModelToBlocks(items, options)
    const keptPreviews = new Set(items.flatMap((item) => item.kind === "image" && item.preview ? [item.preview] : []))

    if (newBlocks.length === 0) {
      throw new Error("The selected content could not be converted into editor blocks")
    }
    if (mode === "append") {
      if (!canAddBlocks(blocksRef.current, newBlocks.length)) {
        throw new Error("This import exceeds your block limit")
      }
      const imageCount = newBlocks.filter((block) => block.type === "image").length
      if (imageCount > 0 && !canAddImages(blocksRef.current, imageCount)) {
        throw new Error("This import exceeds your image limit")
      }
    }

    const fileName = source.file.name
    if (mode === "new") {
      const newId = crypto.randomUUID()
      const storage = getStorage()
      // Keep the review dialog open until the draft is persisted: on failure
      // the dialog surfaces the error and lets the user retry instead of
      // leaving them with nothing but a missed toast. Previews stay alive so
      // the dialog keeps rendering the source while it is still open.
      try {
        await storage.save(newId, source.result.title, pdfOptions, newBlocks, null, undefined, undefined)
      } catch (err) {
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "pdfImport" })
        throw err
      }
      releaseImportPreviews(source.result.items, keptPreviews)
      setPdfImport(null)
      try {
        // Change the route after the write so useDraft performs its normal
        // hydration path for the new identifier. Calling switchDraft directly
        // can silently no-op when the draft index has not observed the write yet.
        await navigate({ to: "/new", search: { draft: newId } })
        toast.success(`Imported "${source.result.title}"`)
      } catch (err) {
        // The draft is saved server-side; only opening it failed.
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "pdfImport" })
        toast.error("The draft was created, but opening it failed. Find it in your drafts list.")
      }
    } else {
      releaseImportPreviews(source.result.items, keptPreviews)
      setPdfImport(null)
      pushUndo()
      setBlocks((prev) => [...prev, ...newBlocks])
      setSelectedId(newBlocks[0]?.id)
      toast.success(`Appended ${newBlocks.length} block(s) from "${fileName}"`)
    }
  }

  const handleImportDocx = async (file: File) => {
    const loadingToast = toast.loading("Converting Word document...")
    try {
      const result = await importDocument(file, {
        localOcr: false,
        onProgress: ({ stage, completed, total }) => toast.loading(`Converting Word document... ${stage === "extracting" ? Math.round((completed / Math.max(1, total)) * 100) : 100}%`, { id: "docx-import" }),
      })
      toast.dismiss(loadingToast)
      toast.dismiss("docx-import")
      if (result.items.length === 0) {
        toast.error("No content could be extracted from this Word document")
        return
      }
      setPdfImport({ file, result })
      Analytics.fileImported("docx", result.items.length, {
        pageCount: result.totalPages,
        warningCount: result.warnings?.length ?? 0,
        durationMs: result.stats?.durationMs,
      })
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.dismiss("docx-import")
      toast.error(err?.message || "Failed to import Word document")
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "docxImport" })
    }
  }
  useEffect(() => { handleImportDocxRef.current = handleImportDocx }, [handleImportDocx])

  const handleOpenFileBrowser = () => {
    underleafInputRef.current?.click()
  }

  const handleOpenPdfFileBrowser = () => {
    pdfInputRef.current?.click()
  }

  const handleOpenDocxFileBrowser = () => {
    docxInputRef.current?.click()
  }

  const handleOpenImageFileBrowser = () => {
    imageInputRef.current?.click()
  }

  const { setTheme, theme, resolvedTheme } = useTheme()

  const handleOpenVersionHistory = () => {
    setVersionHistoryOpen(true)
    loadVersions()
    Analytics.versionHistoryOpened()
  }

  const handleOpenFile = async () => {
    const path = await desktopOpenFile()
    if (!path) return
    await switchDraft(path)
  }

  const handleSaveAs = async () => {
    const path = await desktopSaveAs(title)
    if (!path) return
    saveNow(true)
  }

  const editorCommands = useMemo<Command[]>(() => {
    const compileCommand: Command = compile.isPending
      ? {
          id: "cancel-compilation",
          label: "Cancel Compilation",
          description: "Stop the current PDF build",
          icon: XIcon,
          shortcut: modDisplay("Cmd+Enter"),
          keywords: ["compile", "abort", "stop", "build"],
          onSelect: handleAbortCompile,
        }
      : {
          id: "compile-pdf",
          label: "Compile PDF",
          description: isUploadingImages ? "Wait for images to finish uploading" : "Build a fresh PDF preview",
          icon: PlayIcon,
          shortcut: modDisplay("Cmd+Enter"),
          keywords: ["build", "render", "preview", "typst"],
          disabled: isUploadingImages,
          onSelect: handleCompile,
        }

    const commands: Command[] = [
      {
        id: "open-document",
        label: "Open Document",
        description: "Open an Underleaf document from your device",
        icon: UploadIcon,
        shortcut: modDisplay("Cmd+Alt+O"),
        keywords: ["import", "file", "underleaf", "load"],
        onSelect: () => {
          if (isDesktopEnv()) handleOpenFile()
          else handleOpenFileBrowser()
        },
      },
      {
        id: "save-document",
        label: "Save",
        description: "Save the current document",
        icon: FloppyDiskIcon,
        shortcut: modDisplay("Cmd+S"),
        keywords: ["write", "persist"],
        onSelect: saveNow,
      },
      {
        id: "save-as-template",
        label: "Save as Template",
        description: "Turn this document into a reusable template",
        icon: BookIcon,
        keywords: ["template", "duplicate", "reuse"],
        onSelect: handleSaveAsTemplate,
      },
      {
        id: "import-underleaf",
        label: "Import .underleaf",
        description: "Bring an Underleaf document into this workspace",
        icon: UploadIcon,
        keywords: ["open", "file", "import"],
        onSelect: handleOpenFileBrowser,
      },
      {
        id: "import-pdf",
        label: "Import PDF",
        description: "Extract document content from a PDF",
        icon: FileTextIcon,
        keywords: ["upload", "extract", "document"],
        onSelect: handleOpenPdfFileBrowser,
      },
      {
        id: "import-docx",
        label: "Import Word Document",
        description: "Extract content from a .docx file",
        icon: FileTextIcon,
        keywords: ["word", "docx", "upload", "extract"],
        onSelect: handleOpenDocxFileBrowser,
      },
      {
        id: "import-image",
        label: "Import Image",
        description: "Add one or more images to the document",
        icon: FileTextIcon,
        keywords: ["picture", "photo", "upload", "figure"],
        onSelect: handleOpenImageFileBrowser,
      },
      ...(canUndo ? [{
        id: "undo",
        label: "Undo",
        description: "Reverse the last document change",
        icon: ArrowCounterClockwiseIcon,
        shortcut: modDisplay("Cmd+Z"),
        keywords: ["back", "revert"],
        onSelect: undo,
      }] : []),
      ...(canRedo ? [{
        id: "redo",
        label: "Redo",
        description: "Restore the last undone change",
        icon: ArrowClockwiseIcon,
        shortcut: modDisplay("Cmd+Shift+Z"),
        keywords: ["forward", "restore"],
        onSelect: redo,
      }] : []),
      {
        id: "version-history",
        label: "Version History",
        description: "Review and restore saved versions",
        icon: ClockCounterClockwiseIcon,
        shortcut: modDisplay("Cmd+Alt+Y"),
        keywords: ["versions", "restore", "snapshots"],
        onSelect: handleOpenVersionHistory,
      },
      {
        id: "select-all-blocks",
        label: "Select All Blocks",
        description: `Select all ${blocks.length} blocks in this document`,
        icon: CheckSquareIcon,
        shortcut: modDisplay("Cmd+A"),
        keywords: ["selection", "blocks", "edit"],
        disabled: blocks.length === 0,
        onSelect: handleSelectAll,
      },
      ...(selectionMode ? [{
        id: "finish-selection",
        label: "Finish Selection",
        description: "Leave multi-select mode",
        icon: CheckIcon,
        keywords: ["done", "select", "cancel"],
        onSelect: handleDeselectAll,
      }] : [{
        id: "start-selection",
        label: "Select Blocks",
        description: "Choose multiple blocks for a batch action",
        icon: CheckSquareIcon,
        keywords: ["selection", "multi-select", "batch"],
        onSelect: handleStartSelection,
      }]),
      ...(selectedIds.length > 0 ? [
        {
          id: "deselect-all-blocks",
          label: `Deselect All (${selectedIds.length})`,
          description: "Clear the current block selection",
          icon: XIcon,
          keywords: ["selection", "clear"],
          onSelect: handleDeselectAll,
        },
        {
          id: "duplicate-selected-blocks",
          label: `Duplicate Selected (${selectedIds.length})`,
          description: "Copy the selected blocks in place",
          icon: CopyIcon,
          keywords: ["copy", "clone", "selection"],
          onSelect: () => duplicateBlocks(selectedIds),
        },
        {
          id: "delete-selected-blocks",
          label: `Delete Selected (${selectedIds.length})`,
          description: "Remove the selected blocks",
          icon: TrashIcon,
          keywords: ["remove", "selection", "delete"],
          onSelect: () => requestDeleteBlocks(),
        },
      ] : []),
      compileCommand,
      {
        id: "download-pdf",
        label: "Download PDF",
        description: isUploadingImages ? "Wait for images to finish uploading" : "Compile and download the PDF",
        icon: DownloadSimpleIcon,
        shortcut: modDisplay("Cmd+Shift+Enter"),
        keywords: ["export", "build", "file"],
        disabled: compile.isPending || isUploadingImages,
        onSelect: handleDownloadClick,
      },
      {
        id: "export-docx",
        label: "Export as Word",
        description: "Create a .docx version of this document",
        icon: FileTextIcon,
        keywords: ["word", "docx", "download"],
        disabled: compile.isPending || isUploadingImages,
        onSelect: handleExportDocx,
      },
      {
        id: "export-markdown",
        label: "Export as Markdown",
        description: "Export the document as Markdown text",
        icon: FileTextIcon,
        keywords: ["md", "text", "download"],
        onSelect: handleExportMarkdown,
      },
      {
        id: "export-html",
        label: "Export as HTML",
        description: "Export the document as a web page",
        icon: CodeIcon,
        keywords: ["web", "html", "download"],
        onSelect: handleExportHtml,
      },
      {
        id: "export-underleaf",
        label: "Export as .underleaf",
        description: "Download an editable Underleaf document",
        icon: DownloadSimpleIcon,
        keywords: ["backup", "file", "download"],
        onSelect: handleExportUnderleaf,
      },
      ...(isWide ? [{
        id: "toggle-pdf-preview",
        label: showPdfPreview ? "Hide PDF Preview" : "Show PDF Preview",
        description: showPdfPreview ? "Give the editor more room" : "Open the live PDF preview",
        icon: showPdfPreview ? EyeSlashIcon : EyeIcon,
        keywords: ["preview", "pdf", "panel"],
        onSelect: handleTogglePdfPreview,
      }] : []),
      ...(isDesktopEnv() ? [{
        id: "toggle-terminal",
        label: showTerminal ? "Hide Terminal" : "Show Terminal",
        description: "Open the local code terminal",
        icon: TerminalIcon,
        keywords: ["shell", "console", "code", "desktop"],
        onSelect: () => setShowTerminal((value) => !value),
      }] : []),
      {
        id: "toggle-block-toolbar",
        label: showBlockDock ? "Hide Block Toolbar" : "Show Block Toolbar",
        description: "Toggle the quick insert toolbar",
        icon: SquaresFourIcon,
        keywords: ["blocks", "insert", "dock", "toolbar"],
        onSelect: () => setShowBlockDock(!showBlockDock),
      },
      {
        id: "toggle-agent-tab",
        label: pdfOptions.showAgentTab ? "Hide AI Agent Tab" : "Show AI Agent Tab",
        description: "Toggle the document assistant panel",
        icon: ChatTextIcon,
        keywords: ["ai", "assistant", "chat", "panel"],
        onSelect: () => setPdfOptions((options) => ({ ...options, showAgentTab: !options.showAgentTab })),
      },
      {
        id: "toggle-source-tab",
        label: pdfOptions.showSourceTab ? "Hide Source Tab" : "Show Source Tab",
        description: "Toggle the raw Typst source panel",
        icon: CodeIcon,
        keywords: ["typst", "source", "code"],
        onSelect: () => setPdfOptions((options) => ({ ...options, showSourceTab: !options.showSourceTab })),
      },
      {
        id: "document-settings",
        label: "Document Settings",
        description: "Configure fonts, layout, and PDF options",
        icon: SlidersIcon,
        keywords: ["preferences", "pdf", "layout", "fonts"],
        onSelect: () => setSettingsOpen(true),
      },
      ...([
        ["pageNumbers", "Page Numbers", pdfOptions.pageNumbers ?? true],
        ["header", "Header", pdfOptions.header ?? false],
        ["footer", "Footer", pdfOptions.footer ?? true],
        ["syntaxHighlighting", "Syntax Highlighting", pdfOptions.syntaxHighlighting ?? true],
        ["lineNumbers", "Code Line Numbers", pdfOptions.lineNumbers ?? false],
      ] as Array<[string, string, boolean]>).map(([key, label, enabled]) => ({
        id: `toggle-${key}`,
        label: `${enabled ? "Hide" : "Show"} ${label}`,
        description: `Toggle ${label.toLowerCase()} in the generated PDF`,
        icon: CheckIcon,
        keywords: ["document", "pdf", label.toLowerCase()],
        onSelect: () => setPdfOptions((options) => ({ ...options, [key]: !options[key as keyof typeof options] })),
      })),
      ...BLOCK_CATALOG.map((block) => ({
        id: `insert-block-${block.type}`,
        label: `Insert ${block.label}`,
        description: `Add a ${block.label.toLowerCase()} to the document`,
        icon: block.icon,
        keywords: ["insert", "block", ...block.keywords],
        disabled: blocks.length >= getBlockLimit(),
        onSelect: () => addBlock(block.type),
      })),
    ]

    return commands
  }, [
    addBlock,
    blocks.length,
    canRedo,
    canUndo,
    compile.isPending,
    duplicateBlocks,
    handleCompile,
    handleDownloadClick,
    handleExportDocx,
    handleExportHtml,
    handleExportMarkdown,
    handleExportUnderleaf,
    handleOpenDocxFileBrowser,
    handleOpenFile,
    handleOpenFileBrowser,
    handleOpenImageFileBrowser,
    handleOpenPdfFileBrowser,
    handleOpenVersionHistory,
    handleSaveAsTemplate,
    handleStartSelection,
    handleTogglePdfPreview,
    isDesktop,
    isUploadingImages,
    isWide,
    pdfOptions,
    redo,
    requestDeleteBlocks,
    saveNow,
    selectedIds,
    selectionMode,
    setPdfOptions,
    setSettingsOpen,
    setShowBlockDock,
    showBlockDock,
    showPdfPreview,
    showTerminal,
    undo,
    userPlan,
  ])

  useRegisterCommands("Editor", editorCommands)

  useRegisterCommands("View", useMemo(() => [{
    id: "toggle-focus-mode",
    label: focusMode ? "Exit Focus Mode" : "Enter Focus Mode",
    description: focusMode ? "Return to the standard editor layout" : "Write in a distraction-free document canvas",
    shortcut: modDisplay("Cmd+Shift+F"),
    onSelect: focusMode ? exitFocusMode : enterFocusMode,
  }], [enterFocusMode, exitFocusMode, focusMode]))

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isInput = isEditingTarget(e.target)

      const isCmdOrCtrl = e.metaKey || e.ctrlKey

      if (isCmdOrCtrl) {
        // Alt-modified shortcuts match on e.code: Option swaps e.key to a symbol
        // character on macOS (e.g. ⌥⌘O → "ø"), so key-based matching would break.
        if (e.altKey) {
          switch (e.code) {
            case "KeyO":
              if (!isInput) {
                e.preventDefault()
                Analytics.keyboardShortcut("open_file")
                if (isDesktopEnv()) {
                  handleOpenFile()
                } else {
                  handleOpenFileBrowser()
                }
              }
              return
            case "KeyN":
              if (!isInput) {
                e.preventDefault()
                Analytics.keyboardShortcut("new_draft")
                handleNewDraft()
              }
              return
            case "KeyY":
              if (!isInput) {
                e.preventDefault()
                Analytics.keyboardShortcut("version_history")
                handleOpenVersionHistory()
              }
              return
          }
        }

        switch (e.key.toLowerCase()) {
          case "f":
            if (e.shiftKey && !e.altKey) {
              e.preventDefault()
              if (focusMode) exitFocusMode()
              else enterFocusMode()
            }
            break
          case "s":
            if (!e.altKey) {
              e.preventDefault()
              if (e.shiftKey) {
                Analytics.keyboardShortcut("save_as")
                if (isDesktopEnv()) {
                  handleSaveAs()
                } else {
                  handleExportUnderleaf()
                }
              } else {
                Analytics.keyboardShortcut("save")
                saveNow()
              }
            }
            break
          case "enter":
            if (!e.altKey) {
              e.preventDefault()
              if (e.shiftKey) {
                Analytics.keyboardShortcut("compile_and_download")
                handleCompileAndDownload()
              } else {
                Analytics.keyboardShortcut("compile")
                handleCompile()
              }
            }
            break
          case "z":
            if (!isInput && !e.altKey) {
              e.preventDefault()
              if (e.shiftKey) {
                Analytics.keyboardShortcut("redo")
                redo()
              } else {
                Analytics.keyboardShortcut("undo")
                undo()
              }
            }
            break
          case "y":
            if (!isInput && !e.altKey) {
              e.preventDefault()
              Analytics.keyboardShortcut("redo")
              redo()
            }
            break
          case "a":
            if (!isInput && !e.altKey) {
              e.preventDefault()
              Analytics.keyboardShortcut("select_all")
              handleSelectAll()
            }
            break
          case "/":
            if (!isInput && !e.altKey) {
              e.preventDefault()
              Analytics.keyboardShortcut("help")
              window.open("/help", "_self")
            }
            break
        }
      }

      if (!isInput) {
        if (e.key === "Delete" || e.key === "Backspace") {
          if (selectedIds.length > 0) {
            e.preventDefault()
            Analytics.keyboardShortcut("delete_selected")
            requestDeleteBlocks()
          }
        } else if (e.key === "Escape") {
          const target = e.target as HTMLElement | null
          const inOverlay = Boolean(target?.closest?.('[role="dialog"], [role="menu"]'))
          if (!inOverlay && (selectedIds.length > 1 || selectionMode)) {
            e.preventDefault()
            setSelectedIds([])
            setSelectionMode(false)
          }
        }
      }
    }

    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [undo, redo, saveNow, handleCompile, handleCompileAndDownload, handleNewDraft, handleOpenVersionHistory, createNewDraft, handleOpenFileBrowser, handleExportUnderleaf, handleOpenFile, handleSaveAs, handleSelectAll, selectionMode, selectedIds, requestDeleteBlocks, focusMode, enterFocusMode, exitFocusMode])

  useEffect(() => {
    const handlePaste = async (e: ClipboardEvent) => {
      if (isEditingTarget(e.target)) return

      const clipboardData = e.clipboardData
      if (!clipboardData) return

      let pastedFiles: File[] = []

      // 1. Check clipboardData.files first (some browsers expose images via files)
      const dtFiles = clipboardData.files
      if (dtFiles) {
        for (let i = 0; i < dtFiles.length; i++) {
          const f = dtFiles[i]
          if (isImageFile(f)) pastedFiles.push(f)
        }
      }

      // 2. Fall back to clipboardData.items with type priority
      if (pastedFiles.length === 0) {
        const items = clipboardData.items
        if (items) {
          const typePriority = [
            "image/png",
            "image/jpeg",
            "image/webp",
            "image/gif",
            "image/bmp",
            "image/tiff",
            "image/heic",
            "image/heif",
          ]
          for (const item of Array.from(items)) {
            const idx = typePriority.indexOf(item.type)
            if (idx >= 0) {
              const file = item.getAsFile()
              if (file) pastedFiles.push(file)
            }
          }
        }
      }

      if (pastedFiles.length === 0) return

      e.preventDefault()

      await processImageFiles(pastedFiles)
    }

    document.addEventListener("paste", handlePaste)
    return () => document.removeEventListener("paste", handlePaste)
  }, [pushUndo])

  const menuHandlersRef = useRef({
    addBlock,
    createNewDraft,
    handleOpenFile,
    handleOpenFileBrowser,
    saveNow,
    handleSaveAs,
    handleExportUnderleaf,
    handleCompile,
    handleCompileAndDownload,
    handleDownloadClick,
    undo,
    redo,
    handleOpenVersionHistory,
    setPdfOptions,
    setTheme,
    handleSelectAll,
    handleDeselectAll,
    handleStartSelection,
    requestDeleteBlocks,
  })
  useEffect(() => { menuHandlersRef.current = {
    addBlock,
    createNewDraft,
    handleOpenFile,
    handleOpenFileBrowser,
    saveNow,
    handleSaveAs,
    handleExportUnderleaf,
    handleCompile,
    handleCompileAndDownload,
    handleDownloadClick,
    undo,
    redo,
    handleOpenVersionHistory,
    setPdfOptions,
    setTheme,
    handleSelectAll,
    handleDeselectAll,
    handleStartSelection,
    requestDeleteBlocks,
  }}, [addBlock, createNewDraft, handleOpenFile, handleOpenFileBrowser, saveNow, handleSaveAs, handleExportUnderleaf, handleCompile, handleCompileAndDownload, handleDownloadClick, undo, redo, handleOpenVersionHistory, setPdfOptions, setTheme, handleSelectAll, handleDeselectAll, handleStartSelection, requestDeleteBlocks])

  type MenuHandlers = typeof menuHandlersRef.current

  const menuActionHandlers: Record<MenuAction, (h: MenuHandlers) => void> = {
    "new-draft": (h) => h.createNewDraft(),
    "open-file": (h) => {
      if (isDesktopEnv()) {
        h.handleOpenFile()
      } else {
        h.handleOpenFileBrowser()
      }
    },
    "save": (h) => h.saveNow(),
    "save-as": (h) => {
      if (isDesktopEnv()) {
        h.handleSaveAs()
      } else {
        h.handleExportUnderleaf()
      }
    },
    "export-pdf": (h) => h.handleCompile(),
    "download-pdf": (h) => h.handleCompileAndDownload(),
    "undo": (h) => h.undo(),
    "redo": (h) => h.redo(),
    "version-history": (h) => h.handleOpenVersionHistory(),
    "show-source-tab": (h) => h.setPdfOptions((p) => ({ ...p, showSourceTab: !p.showSourceTab })),
    "show-agent-tab": (h) => h.setPdfOptions((p) => ({ ...p, showAgentTab: !p.showAgentTab })),
    "show-blocks-toolbar": () => {
      const store = useEditorUIStore.getState()
      store.setShowBlockDock(!store.showBlockDock)
    },
    "toggle-preview": () => handleTogglePdfPreview(),
    "theme-light": (h) => h.setTheme("light"),
    "theme-dark": (h) => h.setTheme("dark"),
    "theme-system": (h) => h.setTheme("system"),
    "page-numbers": (h) => h.setPdfOptions((p) => ({ ...p, pageNumbers: !p.pageNumbers })),
    "header": (h) => h.setPdfOptions((p) => ({ ...p, header: !p.header })),
    "footer": (h) => h.setPdfOptions((p) => ({ ...p, footer: !p.footer })),
    "syntax-highlighting": (h) => h.setPdfOptions((p) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting })),
    "line-numbers": (h) => h.setPdfOptions((p) => ({ ...p, lineNumbers: !p.lineNumbers })),
    "start-selection": (h) => h.handleStartSelection(),
    "select-all": (h) => h.handleSelectAll(),
    "deselect-all": (h) => h.handleDeselectAll(),
    "delete-selected": (h) => h.requestDeleteBlocks(),
    "help-center": () => window.open("/help", "_self"),
    "getting-started": () => window.open("/help/getting-started", "_self"),
    "block-types": () => window.open("/help/block-types", "_self"),
    "keyboard-shortcuts": () => window.open("/help/keyboard-shortcuts", "_self"),
    "about": () => window.open("/help/about", "_self"),
    "check-for-updates": () => {
      invoke<{ available: boolean; version?: string }>("check_for_updates").then((r) => {
        if (r.available) {
          if (window.confirm(`Underleaf ${r.version} is available. Download and install now?`)) {
            invoke("install_update").then(() => {
              alert("Update installed. Please restart the app.")
            }).catch((e) => {
              alert(`Failed to install update: ${e}`)
            })
          }
        } else {
          alert("You're up to date!")
        }
      }).catch((e) => {
        alert(`Update check failed: ${e}`)
      })
    },
  }

  useEffect(() => {
    if (!isDesktopEnv()) return

    const unlisten = on("menu-action", (payload) => {
      const h = menuHandlersRef.current
      const action = payload as string
      if (action.startsWith("insert-")) {
        const type = action.slice("insert-".length) as BlockType
        if (getDefaultData(type) === undefined) {
          logger.warn(`[new] ignoring unknown insert block type from menu: ${type}`)
          return
        }
        h.addBlock(type)
        return
      }
      menuActionHandlers[action as MenuAction]?.(h)
    })

    return () => {
      unlisten()
    }
  }, [])

  const switchDraftRef = useRef(switchDraft)
  useEffect(() => { switchDraftRef.current = switchDraft }, [switchDraft])

  useEffect(() => {
    if (!isDesktopEnv()) return

    const unlisten = on("open-file-request", (payload) => {
      if (typeof payload !== "string" || payload === "") {
        logger.warn("[new] ignoring invalid open-file-request payload")
        return
      }
      void switchDraftRef.current(payload)
    })

    return () => {
      unlisten()
    }
  }, [])

  useEffect(() => {
    if (!isDesktopEnv()) return
    invoke("set_menu_state", {
      state: {
        "show-blocks-toolbar": showBlockDock,
        "toggle-preview": isWide && showPdfPreview,
        "show-source-tab": pdfOptions.showSourceTab ?? false,
        "show-agent-tab": pdfOptions.showAgentTab ?? true,
        "page-numbers": pdfOptions.pageNumbers ?? true,
        "header": pdfOptions.header ?? false,
        "footer": pdfOptions.footer ?? true,
        "syntax-highlighting": pdfOptions.syntaxHighlighting ?? true,
        "line-numbers": pdfOptions.lineNumbers ?? false,
        "theme-light": theme === "light",
        "theme-dark": theme === "dark",
        "theme-system": theme === "system",
      },
    }).catch((err: unknown) => {
      logger.warn(`[new] menu state sync failed: ${err instanceof Error ? err.message : String(err)}`)
    })
  }, [isWide, pdfOptions, showBlockDock, showPdfPreview, theme])

  const selected = isLoaded ? findBlockById(blocks, selectedId ?? "") : null
  const availableBlockLabels = useMemo(() => collectBlockLabels(blocks, {
    figureLabels: pdfOptions.figureLabels,
    tableLabels: pdfOptions.tableLabels,
    mathLabels: pdfOptions.mathLabels,
  }), [blocks, pdfOptions.figureLabels, pdfOptions.mathLabels, pdfOptions.tableLabels])

  const moveFocusBlock = (blockId: string, direction: -1 | 1) => {
    const currentBlocks = useDraftStore.getState().blocks
    const currentIndex = currentBlocks.findIndex((block) => block.id === blockId)
    const targetIndex = currentIndex + direction
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= currentBlocks.length) return
    finalizeUndoGroup()
    pushUndo()
    useDraftStore.getState().setBlocks(reorderSingleBlock(currentBlocks, blockId, currentBlocks[targetIndex].id))
    setFocusActiveBlockId(blockId)
    focusEditorBlock(blockId)
    Analytics.blockReordered(currentBlocks.length)
  }

  const duplicateFocusBlock = (blockId: string) => {
    finalizeUndoGroup()
    const copyIds = duplicateBlocks([blockId], false)
    const copyId = copyIds[copyIds.length - 1]
    if (!copyId) return
    setFocusActiveBlockId(copyId)
    focusEditorBlock(copyId)
  }

  const insertFocusBlockAfter = (blockId: string, type: BlockType = "section") => {
    finalizeUndoGroup()
    const newId = insertBlockAt(blockId, type, 1, false)
    if (!newId) return false
    setFocusActiveBlockId(newId)
    focusEditorBlock(newId)
    return true
  }

  const renderDocumentBlockEditor = (block: Block) => (
    <BlockEditor
      block={block}
      onUpdate={updateBlock}
      onNameChange={renameBlock}
      enforceMandatory={pdfOptions.enforceMandatory}
      syntaxHighlighting={pdfOptions.syntaxHighlighting}
      onRunCodeBlock={isDesktopEnv() ? handleRunCodeBlock : undefined}
      onSaveBlockDefaults={saveBlockDefault}
      onClearBlockDefaults={clearBlockDefault}
      blockDefaultsExist={!!blockDefaults[block.type as keyof BlockDefaultsMap]}
      availableLabels={availableBlockLabels}
      canInsertBlock={(type) => canInsertBlockAt(block.id, type)}
      onSlashCommandOpen={beginUndoTransaction}
      onSlashCommandCancel={cancelUndoTransaction}
      onInsertBlock={(type) => focusMode
        ? insertFocusBlockAfter(block.id, type)
        : (() => {
            const newId = insertBlockAt(block.id, type, 1)
            if (!newId) return false
            focusEditorBlock(newId)
            return true
          })()}
    />
  )

  function matchesSearch(block: Block, query: string): boolean {
    if (!query.trim()) return true
    const q = query.toLowerCase()
    const name = (block.name || blockLabels[block.type]).toLowerCase()
    if (name.includes(q)) return true
    if (blockLabels[block.type].toLowerCase().includes(q)) return true
    const preview = getPreview(block).toLowerCase()
    if (preview.includes(q)) return true
    return false
  }

  const blockRowHandlersRef = useRef({
    select: handleBlockClick,
    selectionFor,
    requestDeleteBlocks,
    duplicateBlocks,
    renameBlock,
    toggleBlocksDisabled,
    runCodeBlock: handleRunCodeBlock,
    exportBlock: handleExportBlock,
    toggleCheck,
    menuOpen: handleBlockMenuOpen,
    moveToTop: moveBlocksToTopFor,
    moveToBottom: moveBlocksToBottomFor,
    insertAbove: insertBlockAbove,
    insertBelow: insertBlockBelow,
    blocks,
  })
  blockRowHandlersRef.current = {
    select: handleBlockClick,
    selectionFor,
    requestDeleteBlocks,
    duplicateBlocks,
    renameBlock,
    toggleBlocksDisabled,
    runCodeBlock: handleRunCodeBlock,
    exportBlock: handleExportBlock,
    toggleCheck,
    menuOpen: handleBlockMenuOpen,
    moveToTop: moveBlocksToTopFor,
    moveToBottom: moveBlocksToBottomFor,
    insertAbove: insertBlockAbove,
    insertBelow: insertBlockBelow,
    blocks,
  }
  const blockRowActionsRef = useRef<BlockRowActions | null>(null)
  if (!blockRowActionsRef.current) {
    blockRowActionsRef.current = {
      select: (id, event) => blockRowHandlersRef.current.select(event, id),
      remove: (id) => blockRowHandlersRef.current.requestDeleteBlocks(blockRowHandlersRef.current.selectionFor(id)),
      duplicate: (id) => blockRowHandlersRef.current.duplicateBlocks(blockRowHandlersRef.current.selectionFor(id)),
      rename: (id, name) => blockRowHandlersRef.current.renameBlock(id, name),
      toggleDisabled: (id) => blockRowHandlersRef.current.toggleBlocksDisabled(blockRowHandlersRef.current.selectionFor(id)),
      runCodeBlock: isDesktopEnv()
        ? (id, code, language) => { void blockRowHandlersRef.current.runCodeBlock(id, code, language, "") }
        : undefined,
      exportBlock: (id, format) => {
        const block = findBlockById(blockRowHandlersRef.current.blocks, id)
        if (block) void blockRowHandlersRef.current.exportBlock(block, format)
      },
      toggleCheck: (id) => blockRowHandlersRef.current.toggleCheck(id),
      menuOpen: (id) => blockRowHandlersRef.current.menuOpen(id),
      moveToTop: (id) => blockRowHandlersRef.current.moveToTop(id),
      moveToBottom: (id) => blockRowHandlersRef.current.moveToBottom(id),
      insertAbove: (id) => blockRowHandlersRef.current.insertAbove(id),
      insertBelow: (id) => blockRowHandlersRef.current.insertBelow(id),
    }
  }
  const blockRowActions = blockRowActionsRef.current

  function renderBlockList(blockList: Block[], dropIndex?: number | null) {
    const blocks = blockList.map((block, i) => (
      <div key={block.id}>
        {dropIndex !== null && dropIndex !== undefined && i === dropIndex && (
          <DropIndicator index={i} total={blockList.length} />
        )}
        <div data-block-id={block.id}>
          <SwipeableBlock
            block={block}
            isSelected={block.id === selectedId}
            isMultiSelected={selectedIdSet.has(block.id) && !selectionMode}
            isBeingMultiDragged={multiDragBlockIds.has(block.id) && block.id !== activeId}
            isInSelection={selectedIdSet.has(block.id)}
            selectionCount={selectedIds.length}
            actions={blockRowActions}
            showCheckbox={selectionMode}
            isChecked={selectedIdSet.has(block.id)}
            validationError={validationErrors[block.id]}
            isModified={modifiedBlocks.has(block.id)}
            isCulprit={culpritIds.has(block.id)}
          />
        </div>
      </div>
    ))

    if (dropIndex !== null && dropIndex !== undefined && dropIndex === blockList.length) {
      blocks.push(
        <div key="drop-indicator-end">
          <DropIndicator index={dropIndex} total={blockList.length} />
        </div>
      )
    }

    return blocks
  }

  useEffect(() => {
    document.body.style.overflow = "hidden"
    document.body.style.position = "fixed"
    document.body.style.width = "100%"
    document.body.style.height = "100%"
    return () => {
      document.body.style.overflow = ""
      document.body.style.position = ""
      document.body.style.width = ""
      document.body.style.height = ""
    }
  }, [])

  const handleDeleteSession = async (session: { id: string; title?: string }) => {
    try {
      const delUrl = draftId ? `/api/sessions/${session.id}?draftId=${draftId}` : `/api/sessions/${session.id}`
      await fetch(getApiUrl(delUrl), {
        method: "DELETE",
        headers: { "x-user-id": effectiveUserId },
      })
    } catch (err) {
      logger.warn(`[new] handleDeleteSession failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "deleteSession" })
    }
    setChatSessions((prev) => prev.filter((item) => item.id !== session.id))
    if (agentSessionId === session.id) setAgentSessionId(null)
    deleteCachedChatSession(session.id)
  }

  const handleRenameSession = (session: { id: string; title?: string }) => {
    setOpenDropdownId(null)
    setTimeout(() => {
      setRenamingSession({ id: session.id, title: session.title || "Untitled Chat" })
      setRenameInput(session.title || "Untitled Chat")
    }, 50)
  }

  const handleConfirmRename = async () => {
    if (!renamingSession) return
    const title = renameInput.trim()
    if (!title) return

    const url = draftId ? `/api/sessions/${renamingSession.id}?draftId=${draftId}` : `/api/sessions/${renamingSession.id}`
    try {
      const res = await fetch(getApiUrl(url), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-user-id": effectiveUserId },
        body: JSON.stringify({ title }),
      })
      if (!res.ok) return
      const updated = await res.json() as { title: string; updatedAt: number }
      setChatSessions((prev) => prev.map((s) => (s.id === renamingSession.id ? { id: s.id, title: updated.title, updatedAt: updated.updatedAt } : s)))
    } catch (err) {
      logger.warn(`[new] handleConfirmRename failed: ${err instanceof Error ? err.message : String(err)}`)
    }
    setRenamingSession(null)
    setRenameInput("")
  }

  if (!isLoaded) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    )
  }

  return (
    <div className={cn("flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent", isDesktopEnv() && "pt-0")}>
      <input
        ref={underleafInputRef}
        type="file"
        accept=".underleaf"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (file) {
            await handleImportUnderleaf(file)
            e.target.value = ""
          }
        }}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (file) {
            await handleImportPdf(file)
            e.target.value = ""
          }
        }}
      />
      <input
        ref={docxInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (file) {
            await handleImportDocx(file)
            e.target.value = ""
          }
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = e.target.files
          if (files && files.length > 0) {
            await processImageFiles(Array.from(files))
            e.target.value = ""
          }
        }}
      />
      {!focusMode && <EditorToolbar
        data-tour="toolbar"
        compilePending={compile.isPending}
        onUndo={undo}
        onRedo={redo}
        onCompile={handleCompile}
        onDownload={handleDownloadClick}
        onExportDocx={handleExportDocx}
        onExportMarkdown={handleExportMarkdown}
        onExportHtml={handleExportHtml}
        onExportUnderleaf={handleExportUnderleaf}
        onOpenVersionHistory={handleOpenVersionHistory}
        onNewDraft={handleNewDraft}
        onNewFromTemplate={openTemplatePicker}
        onSave={saveNow}
        onSaveAsTemplate={handleSaveAsTemplate}
        onImportUnderleaf={handleOpenFileBrowser}
        onImportPdf={handleOpenPdfFileBrowser}
        onImportDocx={handleOpenDocxFileBrowser}
        onImportImage={handleOpenImageFileBrowser}
        onToggleSettings={() => setSettingsOpen((o) => !o)}
        onStartSelection={handleStartSelection}
        onDeselectAll={handleDeselectAll}
        onDeleteSelected={() => requestDeleteBlocks()}
        onDuplicateSelected={() => duplicateBlocks(selectedIds)}
        selectionMode={selectionMode}
        checkedCount={selectedIds.length}
        onToggleTerminal={() => setShowTerminal((v) => !v)}
        terminalActive={showTerminal}
        onTogglePdfPreview={isWide ? handleTogglePdfPreview : undefined}
        pdfPreviewActive={isWide && showPdfPreview}
        onReplayTour={isDesktop ? () => setTourOpen(true) : undefined}
        onOpenMobileBlocks={() => { setMobileBlocksOpen(true); setHasUnviewedBlocks(false) }}
        onOpenPreview={() => { Analytics.previewOpened(); setPreviewOpen(true); setHasUnviewedCompile(false) }}
        hasUnviewedBlocks={hasUnviewedBlocks}
        hasUnviewedCompile={hasUnviewedCompile}
        onEnterFocusMode={enterFocusMode}
        onDuplicateBlock={(id) => duplicateBlocks([id])}
        onMoveBlockToTop={moveBlocksToTopFor}
        onMoveBlockToBottom={moveBlocksToBottomFor}
      />}
      <div className={cn("flex flex-1 min-h-0 relative", focusMode ? "md:pt-0" : "md:pt-2 mac:md:pt-0")}>
        <BlockPickerDock
          data-tour="dock"
          onAdd={addBlock}
          visible={showBlockDock && !focusMode}
          canAddBlocks={canAddBlocks}
          canAddImages={canAddImages}
        />
        <div className={cn("flex-col mb-3 mac:mb-0", isDesktop ? "flex" : "hidden md:flex shrink-0 w-80", focusMode && "!hidden")} style={isDesktop ? { width: leftPanelWidth, flexShrink: 0 } : undefined}>
          <div className={cn("flex flex-col flex-1 min-h-0 bg-muted dark:bg-card rounded-2xl overflow-hidden relative transition-opacity duration-200 mac:bg-transparent mac:dark:bg-transparent mac:rounded-none mac:border-r mac:border-border/60", isDraggingFile && "opacity-50")}>
            <AnimatePresence>
              {showBlocksOverlay && (
                <motion.div
                  key="blocks-updating-overlay"
                  className="absolute inset-0 z-20 bg-muted dark:bg-card rounded-2xl overflow-hidden pointer-events-none mac:bg-transparent mac:dark:bg-transparent mac:rounded-none"
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                >
                  <DotGridSpotlight
                    dotColor={resolvedTheme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)"}
                    activeDotColor={resolvedTheme === "dark" ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.14)"}
                    spacing={14}
                    baseRadius={1.2}
                    activeRadius={2}
                    interactionRadius={160}
                    ambient
                  />
                </motion.div>
              )}
            </AnimatePresence>

          {/* Search - above tabs */}
          <div className="px-3 pt-2 pb-0.5">
            {leftSidebarTab === "blocks" ? (
              <div className="relative">
                <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  value={blockSearch}
                  onChange={(e) => setBlockSearch(e.target.value)}
                  placeholder="Search blocks..."
                  className={cn(
                    "h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
                    !blockSearch && "mac:text-center mac:placeholder:text-center"
                  )}
                />
                {blockSearch && (
                  <button type="button"
                    onClick={() => setBlockSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <XIcon weight="regular" className="size-3" />
                  </button>
                )}
              </div>
            ) : (
              <div className="relative">
                <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search chats..."
                  className={cn(
                    "h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
                    !chatSearch && "mac:text-center mac:placeholder:text-center"
                  )}
                />
                {chatSearch && (
                  <button type="button"
                    onClick={() => setChatSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <XIcon weight="regular" className="size-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="px-3 pb-1">
            <Tabs value={leftSidebarTab} onValueChange={(v) => setLeftSidebarTab(v as "blocks" | "history")}>
              <TabsList variant={isDesktopEnv() && isMacOS() ? "default" : "line"} className={cn("w-full grid grid-cols-2 h-7", isDesktopEnv() && isMacOS() && "mac-sb-tabs")}>
                <TabsTrigger value="blocks" className="text-xs px-2">
                  Blocks
                </TabsTrigger>
                <TabsTrigger value="history" className="text-xs px-2">
                  Chats
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {leftSidebarTab === "blocks" ? (
            <>
              <div data-tour="blocks-list" data-testid="blocks-drop-target" className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-2 scroll-fade-b" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
                {blocks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4">
                    <BookIcon className="size-10 opacity-40" />
                    <p className="text-sm">No blocks yet</p>
                    <p className="text-xs max-w-48">Add a cover page, section, or any block to get started, or start from a template</p>
                    <div className="grid grid-cols-3 gap-2 mt-1">
                      {(["cover", "section", "code", "image", "toc", "table"] as const).map((type) => {
                        const Icon = icons[type]
                        return (
                          <Button key={type} variant="secondary" size="xs" className="rounded-full" onClick={() => addBlock(type)}>
                            <Icon className="size-3.5" />
                            {type === "cover" ? "Cover" : type === "toc" ? "TOC" : type.charAt(0).toUpperCase() + type.slice(1)}
                          </Button>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                    <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                      {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks, fileDropIndex)}
                    </SortableContext>
                    <DragOverlay>
                      {activeId ? (
                        <DragOverlayContent blockId={activeId} blocks={blocks} multiDragCount={multiDragBlockIds.size} />
                      ) : null}
                    </DragOverlay>
                  </DndContext>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {isLoadingChatSessions ? (
                  <p className="text-xs text-muted-foreground text-center py-8">Loading history...</p>
                ) : chatSessions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-2 px-4 py-8">
                    <ChatTextIcon className="size-8 opacity-40" />
                    <p className="text-sm font-medium">No chat history</p>
                    <p className="text-xs max-w-48">Start a new AI chat conversation to get help with your document</p>
                  </div>
                ) : (
                  filteredSessions.map((s) => {
                    const isSelected = agentSessionId === s.id
                    return (
                      <ContextMenu key={s.id}>
                        <ContextMenuTrigger>
                          <div
                            onClick={() => {
                              setAgentSessionId(s.id)
                              setCenterTab("agent")
                            }}
                            className={cn(
                              "group flex items-center justify-between px-3 py-2 rounded-lg transition-colors cursor-pointer text-left select-none gap-2",
                              isSelected
                                ? "bg-neutral-200/80 dark:bg-neutral-800 text-foreground font-medium"
                                : "text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
                            )}
                          >
                            <span className="text-sm truncate flex-1 min-w-0">{s.title || "Untitled Chat"}</span>
                            <div className="relative shrink-0">
                              {s.updatedAt && (
                                <span className={cn("text-[11px] text-muted-foreground/70 whitespace-nowrap transition-opacity", openDropdownId === s.id && "opacity-0")}>
                                  {formatConciseDistance(s.updatedAt)}
                                </span>
                              )}
                              <DropdownMenu onOpenChange={(open) => { setOpenDropdownId(open ? s.id : null) }}>
                                <DropdownMenuTrigger onClick={(e) => e.stopPropagation()} className="absolute top-1/2 -translate-y-1/2 right-0 flex items-center justify-center size-5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-all">
                                  <DotsThreeIcon weight="regular" className="size-3.5" />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-36">
                                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleRenameSession(s) }}>
                                    <PencilIcon className="size-3.5 mr-2" />
                                    Rename
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDeleteSession(s) }} className="text-destructive focus:text-destructive">
                                    <TrashIcon className="size-3.5 mr-2" />
                                    Delete
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                        </ContextMenuTrigger>
                        <ContextMenuContent align="start" className="w-40">
                          <ContextMenuItem onClick={() => { setAgentSessionId(s.id); setCenterTab("agent") }}>
                            <ChatTextIcon className="size-4" />
                            Open Chat
                          </ContextMenuItem>
                          <ContextMenuItem onClick={() => handleRenameSession(s)}>
                            <PencilIcon className="size-4" />
                            Rename
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem onClick={async () => { const ok = await copyText(s.id); if (ok) { toast.success("Session ID copied") } else { toast.error("Failed to copy") } }}>
                            <ClipboardIcon className="size-4" />
                            Copy Session ID
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem variant="destructive" onClick={() => handleDeleteSession(s)}>
                            <TrashIcon className="size-4" />
                            Delete
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    )
                  })
                )}
              </div>
            </>
          )}

          {/* Footer */}
          <div className="flex items-center gap-2 px-3 py-2 border-t border-border/30 shrink-0">
            {leftSidebarTab === "blocks" ? (
              <BlockPickerPopover onAddBlock={addBlock} />
            ) : (
              <Button variant="default" className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9" onClick={() => { Analytics.agentTabOpened(); setAgentSessionId(crypto.randomUUID()); setCenterTab("agent") }}>
                <ChatTextIcon className="size-4" />
                New Chat
              </Button>
            )}
          </div>
          </div>

          <Dialog open={renamingSession !== null} onOpenChange={(open) => { if (!open) { setRenamingSession(null); setRenameInput("") } }}>
            <DialogContent className="sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>Rename Chat</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-2">
                <Input
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  placeholder="Chat name"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleConfirmRename()
                    if (e.key === "Escape") { setRenamingSession(null); setRenameInput("") }
                  }}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => { setRenamingSession(null); setRenameInput("") }}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleConfirmRename}>
                    Save
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

        </div>

        {!focusMode && <div
          className="hidden xl:flex shrink-0 w-[6px] cursor-col-resize transition-colors duration-200 bg-transparent hover:bg-border/40 group items-center justify-center"
          onMouseDown={handleLeftResizeStart}
        >
          <div className="size-1 rounded-full bg-transparent group-hover:bg-border/60 transition-colors duration-200" />
        </div>}

      <Sheet open={versionHistoryOpen} onOpenChange={(open) => { setVersionHistoryOpen(open); if (open) { loadVersions(); setRestoredVersionId(null) } }}>
        <SheetContent side="right" className="w-80 p-0 flex flex-col">
          <SheetHeader className="p-4 pb-3 border-none">
            <SheetTitle>Version History</SheetTitle>
            <SheetDescription>
              {versions.length} saved version{versions.length !== 1 ? "s" : ""}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {versions.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">No versions saved yet. Versions are created automatically when you save.</p>
            ) : (
              versions.map((v) => {
                const typeLabel = v.type === "manual_save" ? "Manual Save"
                  : "Auto Save"
                return (
                <ContextMenu key={v.id}>
                  <ContextMenuTrigger>
                    <button type="button"
                      onClick={async () => {
                        await restoreVersion(v)
                        setRestoredVersionId(v.id)
                        Analytics.versionRestored(versions.length)
                        toast.success(`Restored version from ${new Date(v.timestamp).toLocaleString()}`)
                      }}
                      className={cn(
                        "w-full text-left p-3.5 rounded-2xl border-none transition-all cursor-pointer select-none active:scale-[0.98]",
                        "bg-neutral-100/80 hover:bg-neutral-200/70 dark:bg-neutral-800/60 dark:hover:bg-neutral-800",
                        restoredVersionId === v.id && "bg-zinc-200 dark:bg-neutral-700/90"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium truncate flex-1">{v.title || "Untitled Document"}</p>
                        <span className={cn(
                          "text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0",
                          v.type === "manual_save"
                            ? "bg-emerald-200/60 text-emerald-700 dark:bg-emerald-800/40 dark:text-emerald-300"
                            : "bg-neutral-200/60 text-neutral-600 dark:bg-neutral-700/40 dark:text-neutral-400"
                        )}>{typeLabel}</span>
                      </div>
                      {v.label && (
                        <p className="text-xs text-muted-foreground/70 mt-0.5 truncate">{v.label}</p>
                      )}
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-muted-foreground">
                        <div className="flex items-center gap-1.5 min-w-0 truncate">
                          <ClockIcon className="size-3.5 shrink-0" />
                          <span className="text-xs truncate" title={new Date(v.timestamp).toLocaleString()}>{formatRelativeTime(v.timestamp)}</span>
                        </div>
                        <span className="text-xs shrink-0 text-muted-foreground/80 font-normal">{v.blockCount} block{v.blockCount !== 1 ? "s" : ""}</span>
                      </div>
                    </button>
                  </ContextMenuTrigger>
                  <ContextMenuContent align="start" className="w-44">
                    <ContextMenuItem onClick={async () => {
                      await restoreVersion(v)
                      setRestoredVersionId(v.id)
                      Analytics.versionRestored(versions.length)
                      toast.success(`Restored version from ${new Date(v.timestamp).toLocaleString()}`)
                    }}>
                      <ClockCounterClockwiseIcon className="size-4" />
                      Restore
                    </ContextMenuItem>
                    <ContextMenuItem onClick={async () => {
                      const ok = await copyText(v.id)
                      if (ok) { toast.success("Version ID copied") } else { toast.error("Failed to copy") }
                    }}>
                      <ClipboardIcon className="size-4" />
                      Copy Version ID
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
                )
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      <DocumentSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />

      <Sheet open={previewOpen} onOpenChange={(open) => { setPreviewOpen(open); if (open) { Analytics.previewOpened(); setHasUnviewedCompile(false); handleCompile() } else { Analytics.previewClosed() } }}>
        <SheetContent side="right" className="p-0 flex flex-col" showCloseButton={false}>
          <PdfPreview
            onCompile={handleCompile}
            onFixWithAi={handleFixWithAi}
            onOpenFullSize={handleOpenFullSizePreview}
            onDownload={handleDownloadClick}
            onExportDocx={handleExportDocx}
            onExportMarkdown={handleExportMarkdown}
            onExportHtml={handleExportHtml}
            onExportUnderleaf={handleExportUnderleaf}
            onPreviewReady={handlePreviewReady}
            sheet
          />
        </SheetContent>
      </Sheet>

      <Tabs value={centerTab} onValueChange={(v) => { 
        setCenterTab(v as "editor" | "agent"); 
        if (v === "agent") { setHasUnviewedAgentMessage(false); syncAgentBadge(false) }
        if (v === "editor") setHasUnviewedEditorSelection(false);
      }} className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        {pdfOptions.showAgentTab && !focusMode && (
          <div className="hidden md:flex items-center justify-center shrink-0 py-1 absolute top-3 left-0 right-0 z-10">
            <TabsList className="h-11 rounded-full p-0 bg-neutral-200/50 dark:bg-neutral-800/60 border-none shadow-none inline-flex items-center overflow-hidden relative">
              <TabsTrigger
                value="editor"
                className="!h-full py-0 rounded-full px-6 text-sm font-normal text-muted-foreground hover:text-foreground !border-none !border-transparent dark:!border-transparent dark:data-active:!border-transparent dark:data-[state=active]:!border-transparent data-active:!border-transparent shadow-none !shadow-none relative cursor-pointer select-none !bg-transparent data-[active]:!bg-transparent data-[state=active]:!bg-transparent data-[selected]:!bg-transparent dark:data-[active]:!bg-transparent dark:data-[state=active]:!bg-transparent dark:data-[selected]:!bg-transparent data-[selected]:text-foreground dark:data-[selected]:text-white z-10 transition-colors duration-300 ease-in-out"
              >
                {centerTab === "editor" && (
                  <motion.div
                    layoutId="centerTabActivePill-desktop"
                    className="absolute inset-0 rounded-full bg-zinc-300 dark:bg-neutral-700 -z-10 transition-colors duration-300 ease-in-out"
                    transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  />
                )}
                <span className="relative z-10 transition-colors duration-300 ease-in-out">Editor</span>
                {hasUnviewedEditorSelection && centerTab !== "editor" && (
                  <span className="absolute top-2.5 right-3 size-1.5 rounded-full bg-yellow-400 ring-1 ring-background z-20" />
                )}
              </TabsTrigger>
              <TabsTrigger
                value="agent"
                className="!h-full py-0 rounded-full px-6 text-sm font-normal text-muted-foreground hover:text-foreground !border-none !border-transparent dark:!border-transparent dark:data-active:!border-transparent dark:data-[state=active]:!border-transparent data-active:!border-transparent shadow-none !shadow-none relative cursor-pointer select-none !bg-transparent data-[active]:!bg-transparent data-[state=active]:!bg-transparent data-[selected]:!bg-transparent dark:data-[active]:!bg-transparent dark:data-[state=active]:!bg-transparent dark:data-[selected]:!bg-transparent data-[selected]:text-cyan-950 dark:data-[selected]:text-cyan-100 z-10 transition-colors duration-300 ease-in-out"
              >
                {centerTab === "agent" && (
                  <motion.div
                    layoutId="centerTabActivePill-desktop"
                    className="absolute inset-0 rounded-full bg-cyan-100 dark:bg-cyan-950 -z-10 transition-colors duration-300 ease-in-out"
                    transition={{ type: "spring", stiffness: 420, damping: 26 }}
                  />
                )}
                <span className="relative z-10 transition-colors duration-300 ease-in-out">AI Agent</span>
                {hasUnviewedAgentMessage && agentStatus !== "thinking" && centerTab !== "agent" && (
                  <span className="absolute top-2.5 right-3 size-1.5 rounded-full bg-yellow-400 ring-1 ring-background z-20" />
                )}
              </TabsTrigger>
            </TabsList>
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2 z-20">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  Analytics.previewOpened()
                  setPreviewOpen(true)
                  setHasUnviewedCompile(false)
                }}
                className="hidden md:inline-flex xl:hidden relative rounded-full h-8 px-3 text-xs font-medium gap-1.5 bg-background dark:bg-neutral-800 border border-border/60 shadow-md transition-all duration-200 cursor-pointer select-none text-foreground"
                data-cuelume-press
              >
                <FileTextIcon className="size-3.5 text-foreground/80" />
                <span>Preview</span>
                {hasUnviewedCompile && (
                  <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-yellow-400 ring-2 ring-background animate-pulse" />
                )}
              </Button>
              {centerTab === "agent" && (
                <Button
                  variant="secondary"
                  size="icon"
                  className="size-8 rounded-full bg-background dark:bg-neutral-800 shadow-md border border-border/60"
                  onClick={() => {
                    skipAutoSelectRef.current = true
                    setAgentSessionId(null)
                    loadChatSessions()
                  }}
                >
                  <PlusIcon weight="regular" className="size-4" />
                </Button>
              )}
            </div>
          </div>
        )}

        <main ref={mainRef} className={cn(
          "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background touch-pan-y",
          focusMode
            ? "m-0 rounded-none"
            : "md:rounded-2xl md:mb-3 md:pt-8 mac:bg-transparent mac:dark:bg-transparent mac:md:rounded-none mac:md:mb-0",
          !focusMode && !showPdfPreview && "wide:mr-3 mac:wide:mr-0",
        )}>

        {/* Mobile toolbar */}
        {!focusMode && <div className="flex md:hidden items-center justify-between px-3 py-2 border-none shrink-0 relative min-h-[44px]">
          <div className="shrink-0 flex items-center gap-1 z-20">
            <Button variant="secondary" size="icon-sm" className="rounded-full" onClick={handleOpenVersionHistory} data-cuelume-press title="Version history">
              <ClockCounterClockwiseIcon className="size-4" />
            </Button>
          </div>
            <Sheet open={mobileBlocksOpen} onOpenChange={(open) => { setMobileBlocksOpen(open); if (open) setHasUnviewedBlocks(false) }}>
              <SheetContent side="left" className="p-0 flex flex-col pl-[env(safe-area-inset-left)]" showCloseButton={false}>
                <div className="flex flex-col flex-1 min-h-0">
                  <div className="px-3 pt-3 pb-1">
                    <Input
                      value={title || ""}
                      onChange={(e) => setTitle(e.target.value.slice(0, 100))}
                      placeholder="Untitled"
                      className="h-8 text-sm font-semibold border-none bg-transparent dark:bg-transparent hover:bg-muted/40 focus:bg-background dark:focus:bg-transparent focus:ring-1 focus:ring-ring/40 transition-colors px-2 py-0 shadow-none truncate"
                    />
                  </div>
                  <div className="px-3 pb-0.5">
                    {leftSidebarTab === "blocks" ? (
                      <div className="relative">
                        <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                        <Input
                          value={blockSearch}
                          onChange={(e) => setBlockSearch(e.target.value)}
                          placeholder="Search blocks..."
                          className={cn(
                            "h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
                            !blockSearch && "mac:text-center mac:placeholder:text-center"
                          )}
                        />
                        {blockSearch && (
                          <button type="button"
                            onClick={() => setBlockSearch("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                          >
                            <XIcon weight="regular" className="size-3" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="relative">
                        <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                        <Input
                          value={chatSearch}
                          onChange={(e) => setChatSearch(e.target.value)}
                          placeholder="Search chats..."
                          className={cn(
                            "h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search",
                            !chatSearch && "mac:text-center mac:placeholder:text-center"
                          )}
                        />
                        {chatSearch && (
                          <button type="button"
                            onClick={() => setChatSearch("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                          >
                            <XIcon weight="regular" className="size-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="px-3 pb-1">
                    <Tabs value={leftSidebarTab} onValueChange={(v) => setLeftSidebarTab(v as "blocks" | "history")}>
                      <TabsList variant="line" className="w-full grid grid-cols-2 h-7">
                        <TabsTrigger value="blocks" className="text-xs px-2">Blocks</TabsTrigger>
                        <TabsTrigger value="history" className="text-xs px-2">Chats</TabsTrigger>
                      </TabsList>
                    </Tabs>
                  </div>

                  {leftSidebarTab === "blocks" ? (
                    <>
                      <div data-testid="blocks-drop-target" className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-2" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
                        {blocks.length === 0 ? (
                          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4 py-8">
                            <BookIcon className="size-10 opacity-40" />
                            <p className="text-sm">No blocks yet</p>
                            <p className="text-xs max-w-48">Add a cover page, section, or any block to get started</p>
                            <div className="grid grid-cols-3 gap-2 mt-1">
                              {(["cover", "section", "code", "image", "toc", "table"] as const).map((type) => {
                                const Icon = icons[type]
                                return (
                                  <Button key={type} variant="secondary" size="xs" className="rounded-full" onClick={() => addBlock(type)}>
                                    <Icon className={cn("size-3.5", showBlockIconColors ? (blockColors[type] ?? "") : "")} />
                                    {type === "cover" ? "Cover" : type === "toc" ? "TOC" : type.charAt(0).toUpperCase() + type.slice(1)}
                                  </Button>
                                )
                              })}
                            </div>
                          </div>
                        ) : (
                          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                            <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                              {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks, fileDropIndex)}
                            </SortableContext>
                            <DragOverlay>
                              {activeId ? (
                                <DragOverlayContent blockId={activeId} blocks={blocks} multiDragCount={multiDragBlockIds.size} />
                              ) : null}
                            </DragOverlay>
                          </DndContext>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-1.5">
                        {isLoadingChatSessions ? (
                          <p className="text-xs text-muted-foreground text-center py-8">Loading history...</p>
                        ) : chatSessions.length === 0 ? (
                          <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-2 px-4 py-8">
                            <ChatTextIcon className="size-8 opacity-40" />
                            <p className="text-sm font-medium">No chat history</p>
                            <p className="text-xs max-w-48">Start a new AI chat conversation to get help with your document</p>
                          </div>
                        ) : (
                          filteredSessions.map((s) => {
                            const isSelected = agentSessionId === s.id
                            return (
                              <SwipeableChatItem
                                key={s.id}
                                onRename={() => handleRenameSession(s)}
                                onDelete={() => handleDeleteSession(s)}
                              >
                                <ContextMenu>
                                  <ContextMenuTrigger>
                                    <div
                                      onClick={() => {
                                        setAgentSessionId(s.id)
                                        setCenterTab("agent")
                                        setMobileBlocksOpen(false)
                                      }}
                                      className={cn(
                                        "flex items-center justify-between px-3 py-2 rounded-lg transition-colors cursor-pointer text-left select-none gap-2",
                                        isSelected
                                          ? "bg-neutral-200/80 dark:bg-neutral-800 text-foreground font-medium"
                                          : "text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
                                      )}
                                    >
                                      <span className="text-sm truncate flex-1 min-w-0">{s.title || "Untitled Chat"}</span>
                                      <div className="relative shrink-0 flex items-center gap-1.5">
                                        {s.updatedAt && (
                                          <span className={cn("text-[11px] text-muted-foreground/70 whitespace-nowrap transition-opacity", openDropdownId === s.id && "opacity-0")}>
                                            {formatConciseDistance(s.updatedAt)}
                                          </span>
                                        )}
                                        <div className="hidden md:block">
                                          <DropdownMenu onOpenChange={(open) => { setOpenDropdownId(open ? s.id : null) }}>
                                            <DropdownMenuTrigger onClick={(e) => e.stopPropagation()} className="flex items-center justify-center size-5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-all">
                                              <DotsThreeIcon weight="regular" className="size-3.5" />
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end" className="w-36">
                                              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleRenameSession(s) }}>
                                                <PencilIcon className="size-3.5 mr-2" />
                                                Rename
                                              </DropdownMenuItem>
                                              <DropdownMenuSeparator />
                                              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDeleteSession(s) }} className="text-destructive focus:text-destructive">
                                                <TrashIcon className="size-3.5 mr-2" />
                                                Delete
                                              </DropdownMenuItem>
                                            </DropdownMenuContent>
                                          </DropdownMenu>
                                        </div>
                                      </div>
                                    </div>
                                  </ContextMenuTrigger>
                                  <ContextMenuContent align="start" className="w-40">
                                    <ContextMenuItem onClick={() => { setAgentSessionId(s.id); setCenterTab("agent"); setMobileBlocksOpen(false) }}>
                                      <ChatTextIcon className="size-4" />
                                      Open Chat
                                    </ContextMenuItem>
                                    <ContextMenuItem onClick={() => handleRenameSession(s)}>
                                      <PencilIcon className="size-4" />
                                      Rename
                                    </ContextMenuItem>
                                    <ContextMenuSeparator />
                                    <ContextMenuItem onClick={async () => { const ok = await copyText(s.id); if (ok) { toast.success("Session ID copied") } else { toast.error("Failed to copy") } }}>
                                      <ClipboardIcon className="size-4" />
                                      Copy Session ID
                                    </ContextMenuItem>
                                    <ContextMenuSeparator />
                                    <ContextMenuItem variant="destructive" onClick={() => handleDeleteSession(s)}>
                                      <TrashIcon className="size-4" />
                                      Delete
                                    </ContextMenuItem>
                                  </ContextMenuContent>
                                </ContextMenu>
                              </SwipeableChatItem>
                            )
                          })
                        )}
                      </div>
                    </>
                  )}

                </div>

                {/* Footer */}
                <div className="flex items-center gap-2 px-3 py-2 border-t border-border/30 shrink-0">
                  {leftSidebarTab === "blocks" ? (
                    <BlockPickerPopover onAddBlock={addBlock} />
                  ) : (
                    <Button variant="default" className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9" onClick={() => { Analytics.agentTabOpened(); setAgentSessionId(crypto.randomUUID()); setCenterTab("agent") }}>
                      <ChatTextIcon className="size-4" />
                      New Chat
                    </Button>
                  )}
                </div>

                <Dialog open={renamingSession !== null} onOpenChange={(open) => { if (!open) { setRenamingSession(null); setRenameInput("") } }}>
                  <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                      <DialogTitle>Rename Chat</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 pt-2">
                      <Input
                        value={renameInput}
                        onChange={(e) => setRenameInput(e.target.value)}
                        placeholder="Chat name"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleConfirmRename()
                          if (e.key === "Escape") { setRenamingSession(null); setRenameInput("") }
                        }}
                      />
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => { setRenamingSession(null); setRenameInput("") }}>
                          Cancel
                        </Button>
                        <Button size="sm" onClick={handleConfirmRename}>
                          Save
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </SheetContent>
            </Sheet>

          <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-10 max-w-[40%] text-center pointer-events-none">
            <span className="block truncate text-sm font-medium text-foreground">{title || "Untitled"}</span>
          </div>

          <div className="flex items-center gap-1.5 z-20 ml-auto">
          <Button variant="secondary" size="icon-sm" className="rounded-full" onClick={() => setSettingsOpen(true)} data-cuelume-press>
            <SlidersIcon className="size-4" />
          </Button>
        </div>
      </div>}

        {/* Mobile quick actions */}
        {!focusMode && <div className="md:hidden flex items-center justify-between gap-1 px-3 py-1.5 border-none relative min-h-[40px]">
          {pdfOptions.showAgentTab && (
            <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-10">
              <Tabs value={centerTab} onValueChange={(v) => { 
                setCenterTab(v as "editor" | "agent"); 
                if (v === "agent") { setHasUnviewedAgentMessage(false); syncAgentBadge(false) }
                if (v === "editor") setHasUnviewedEditorSelection(false);
              }} className="flex-row items-center gap-0">
                <TabsList className="h-9 rounded-full p-0 bg-neutral-200/50 dark:bg-neutral-800/60 border-none shadow-none inline-flex items-center overflow-hidden relative">
                  <TabsTrigger
                    value="editor"
                    className="!h-full py-0 rounded-full px-4 text-xs font-medium text-muted-foreground hover:text-foreground !border-none !border-transparent dark:!border-transparent dark:data-active:!border-transparent dark:data-[state=active]:!border-transparent data-active:!border-transparent shadow-none !shadow-none relative cursor-pointer select-none !bg-transparent data-[active]:!bg-transparent data-[state=active]:!bg-transparent data-[selected]:!bg-transparent dark:data-[active]:!bg-transparent dark:data-[state=active]:!bg-transparent dark:data-[selected]:!bg-transparent data-[selected]:text-foreground dark:data-[selected]:text-white z-10 transition-colors duration-300 ease-in-out"
                  >
                    {centerTab === "editor" && (
                      <motion.div
                        layoutId="centerTabActivePill-mobile"
                        className="absolute inset-0 rounded-full bg-zinc-300 dark:bg-neutral-700 -z-10 transition-colors duration-300 ease-in-out"
                        transition={{ type: "spring", stiffness: 420, damping: 26 }}
                      />
                    )}
                    <span className="relative z-10 transition-colors duration-300 ease-in-out">Editor</span>
                    {hasUnviewedEditorSelection && centerTab !== "editor" && (
                      <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-yellow-400 ring-1 ring-background z-20" />
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="agent"
                    className="!h-full py-0 rounded-full px-4 text-xs font-medium text-muted-foreground hover:text-foreground !border-none !border-transparent dark:!border-transparent dark:data-active:!border-transparent dark:data-[state=active]:!border-transparent data-active:!border-transparent shadow-none !shadow-none relative cursor-pointer select-none !bg-transparent data-[active]:!bg-transparent data-[state=active]:!bg-transparent data-[selected]:!bg-transparent dark:data-[active]:!bg-transparent dark:data-[state=active]:!bg-transparent dark:data-[selected]:!bg-transparent data-[selected]:text-cyan-950 dark:data-[selected]:text-cyan-100 z-10 transition-colors duration-300 ease-in-out"
                  >
                    {centerTab === "agent" && (
                      <motion.div
                        layoutId="centerTabActivePill-mobile"
                        className="absolute inset-0 rounded-full bg-cyan-100 dark:bg-cyan-950 -z-10 transition-colors duration-300 ease-in-out"
                        transition={{ type: "spring", stiffness: 420, damping: 26 }}
                      />
                    )}
                    <span className="relative z-10 transition-colors duration-300 ease-in-out">AI Agent</span>
                    {hasUnviewedAgentMessage && agentStatus !== "thinking" && centerTab !== "agent" && (
                      <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-yellow-400 ring-1 ring-background z-20" />
                    )}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          )}
          <div className="ml-auto shrink-0 flex items-center gap-1.5 z-20">
            <div className="md:hidden">
              {centerTab === "agent" && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-full size-8 p-0 shrink-0"
                  onClick={() => {
                    skipAutoSelectRef.current = true
                    setAgentSessionId(null)
                    loadChatSessions()
                  }}
                >
                  <PlusIcon weight="regular" className="size-4" />
                </Button>
              )}
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger render={
                <Button variant="secondary" size="sm" disabled={compile.isPending || isUploadingImages} data-cuelume-press aria-label="Download" className="rounded-full size-8 p-0 shrink-0">
                  <DownloadSimpleIcon weight="regular" className="size-4" />
                </Button>
              } />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={handleDownloadClick} disabled={compile.isPending || isUploadingImages}>
                  <DownloadSimpleIcon weight="regular" className="size-4" />
                  <span>Download PDF</span>
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <FileTextIcon className="size-4" />
                    <span>Export…</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">
                    <DropdownMenuItem onClick={handleExportUnderleaf}>
                      <DownloadSimpleIcon weight="regular" className="size-4" />
                      Export as .underleaf
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleExportDocx}>
                      <FileTextIcon className="size-4" />
                      Export as Word
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled className="text-muted-foreground text-xs">
                      Word export may differ from PDF layout
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>}


          <TabsContent value="editor" keepMounted className={cn(
            "flex-1 flex flex-col min-h-0 outline-none transition-opacity duration-200 data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-50",
            focusMode ? "overflow-hidden p-0" : "overflow-y-auto p-4 md:p-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom)+48px)]",
          )}>
            {focusMode ? (
              <FocusModeEditor
                blocks={blocks}
                activeBlockId={focusActiveBlockId}
                title={title}
                saveStatus={saveStatus}
                canUndo={canUndo}
                canRedo={canRedo}
                onTitleChange={(nextTitle) => {
                  pushUndoDebounced()
                  setTitle(nextTitle)
                }}
                onSelect={activateFocusBlock}
                onMove={moveFocusBlock}
                onDuplicate={duplicateFocusBlock}
                onDelete={(blockId) => {
                  finalizeUndoGroup()
                  requestDeleteBlocks([blockId])
                }}
                onInsertAfter={(blockId) => { insertFocusBlockAfter(blockId) }}
                onAddFirstBlock={() => {
                  finalizeUndoGroup()
                  const newId = addBlock("section", false)
                  if (!newId) return
                  setFocusActiveBlockId(newId)
                  focusEditorBlock(newId)
                }}
                onUndo={undo}
                onRedo={redo}
                onOpenPreview={() => {
                  Analytics.previewOpened()
                  setPreviewOpen(true)
                  setHasUnviewedCompile(false)
                }}
                onExit={exitFocusMode}
                renderEditor={renderDocumentBlockEditor}
              />
            ) : selected ? (
              <div>
                {selectedIds.length > 1 && (
                  <div className="mb-2">
                    <span className="inline-flex items-center rounded-full bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 text-[11px] font-medium">
                      {selectedIds.length} blocks selected
                    </span>
                  </div>
                )}
                {renderDocumentBlockEditor(selected)}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4">
                <BookIcon className="size-10 opacity-40" />
                <p className="text-sm">Select a block to edit</p>
                <p className="text-xs max-w-48">Choose a block from the sidebar or add one to get started</p>
                <div className="grid grid-cols-3 gap-2 mt-1">
                  {(["cover", "section", "code", "image", "toc", "table"] as const).map((type) => {
                    const Icon = icons[type]
                    return (
                      <Button key={type} variant="secondary" size="xs" className="rounded-full bg-muted dark:bg-secondary" onClick={() => addBlock(type)}>
                        <Icon className={cn("size-3.5", showBlockIconColors ? (blockColors[type] ?? "") : "")} />
                        {type === "cover" ? "Cover" : type === "toc" ? "TOC" : type.charAt(0).toUpperCase() + type.slice(1)}
                      </Button>
                    )
                  })}
                </div>
                <div className="relative flex items-center gap-2 w-full max-w-48 my-1">
                  <Separator className="flex-1" />
                  <span className="text-xs text-muted-foreground">or</span>
                  <Separator className="flex-1" />
                </div>
                <Button variant="secondary" size="xs" className="rounded-full gap-1.5 bg-muted dark:bg-secondary" onClick={openTemplatePicker}>
                  <SquaresFourIcon className="size-3.5" />
                  Start from template
                </Button>
              </div>
            )}
          </TabsContent>
          {pdfOptions.showAgentTab && (
            <TabsContent value="agent" keepMounted className="flex-1 flex flex-col min-h-0 outline-none transition-opacity duration-200 data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-50">
              <AgentChat
                active={centerTab === "agent"}
                sessionId={agentSessionId}
                onSessionIdChange={setAgentSessionId}
                draftId={draftId}
                blocks={blocks}
                title={title}
                pdfOptions={pdfOptions}
                blockDefaults={blockDefaults}
                onBlocksChange={(newBlocks) => {
                  setBlocks((prev) => {
                    const addedBlocks = Math.max(0, countBlocks(newBlocks) - countBlocks(prev))
                    if (!canAddBlocks(prev, addedBlocks)) return prev
                    const addedImages = countImages(newBlocks) - countImages(prev)
                    if (addedImages > 0 && !canAddImages(prev, addedImages)) return prev
                    return newBlocks
                  })
                }}
                onTitleChange={setTitle}
                onPdfOptionsChange={setPdfOptions}
                embedded
                hideTrigger
                onStatusChange={setAgentStatusWrapped}
                onComplete={handleAgentComplete}
                onAgentAcceptChanges={pushUndo}
                onAgentRejectChanges={handleAgentRejectChanges}
              />
            </TabsContent>
          )}

      </main>
      </Tabs>

        {!focusMode && showPdfPreview && isWide && (
          <>
            <div
              className="hidden wide:flex shrink-0 w-[6px] cursor-col-resize transition-colors duration-200 bg-transparent hover:bg-border/40 group items-center justify-center"
              onMouseDown={handleRightResizeStart}
            >
              <div className="size-1 rounded-full bg-transparent group-hover:bg-border/60 transition-colors duration-200" />
            </div>

            <div className="hidden wide:flex flex-col mb-3 mac:mb-0" style={{ width: rightPanelWidth, flexShrink: 0 }} data-tour="pdf-panel">
              <div className="flex flex-col flex-1 min-h-0 bg-muted dark:bg-card rounded-2xl overflow-hidden mac:bg-transparent mac:dark:bg-transparent mac:rounded-none mac:border-l mac:border-border/60">
                <PdfPreview
                  onCompile={handleCompile}
                  onFixWithAi={handleFixWithAi}
                  onOpenFullSize={handleOpenFullSizePreview}
                  onDownload={handleDownloadClick}
                  onExportDocx={handleExportDocx}
                  onExportMarkdown={handleExportMarkdown}
                  onExportHtml={handleExportHtml}
                  onExportUnderleaf={handleExportUnderleaf}
                  onPreviewReady={handlePreviewReady}
                  pinchToResize={pdfOptions.pinchToResize ?? true}
                />
              </div>
            </div>
          </>
        )}

      </div>

      {isDesktopEnv() && (
        <TerminalPanel
          ref={terminalRef}
          visible={showTerminal && !focusMode}
          onClose={() => setShowTerminal(false)}
          runState={runState}
          onKillRun={handleKillRun}
          onInsertOutput={handleInsertRunOutput}
          onInsertFigures={(result) => void handleInsertRunFigures(result)}
          onDismissResult={() => updateRunState(null)}
        />
      )}

      <Dialog open={confirmRun !== null} onOpenChange={(open: boolean) => { if (!open) setConfirmRun(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Run this code block?</DialogTitle>
            <DialogDescription>
              {confirmRun?.reasons && confirmRun.reasons.length > 0 && (
                <>
                  This code needs a second look: {confirmRun.reasons.join(", ")}.
                  <br />
                </>
              )}
              Code blocks run on your computer with your account's permissions. Only run code you trust.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmRun(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleConfirmRun}>Run anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showUpgradeDialog !== null} onOpenChange={(open: boolean) => { if (!open) setShowUpgradeDialog(null); else if (showUpgradeDialog) Analytics.upgradeDialogViewed(showUpgradeDialog) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start your 7-day free trial</DialogTitle>
            <DialogDescription>
              {showUpgradeDialog === "blocks"
                ? "You've reached the block limit for your current plan. Upgrade to Premium for 500 blocks per document."
                : showUpgradeDialog === "drafts"
                  ? "You've reached the document limit for your current plan. Upgrade to Premium for 50 saved documents."
                  : showUpgradeDialog === "export"
                    ? userPlan === "free"
                      ? "You've reached the weekly DOCX export limit. Upgrade to Premium for 200 exports per week."
                      : "Export to Word requires an account. Sign in to get 50 exports per week."
                    : showUpgradeDialog === "images"
                      ? userPlan === "free"
                        ? "You've reached the 30-image limit for your current plan. Upgrade to Premium for unlimited images."
                        : "You've reached the 10-image limit. Sign in for higher limits or upgrade to Premium for unlimited images."
                        : showUpgradeDialog === "templates"
                          ? "Publishing templates to the marketplace is a Premium feature. Upgrade to publish."
                          : showUpgradeDialog === "signup"
                            ? "Your free account is ready. Upgrade to Premium for higher limits, unlimited images, and more powerful features."
                          : "Upgrade to Premium for access to higher limits and better features."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button
              variant="default"
              size="lg"
              className="justify-center gap-2"
              onClick={async () => {
                Analytics.upgradeClicked()
                if (!user) {
                  setShowUpgradeSignInDialog(true)
                  return
                }
                try {
                  const url = await createCheckoutSession("monthly")
                  window.location.href = url
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to start checkout")
                }
              }}
            >
              <RocketIcon className="size-4" />
              Start free trial
            </Button>
          </div>
          {!user && (
            <p className="text-xs text-muted-foreground text-center">
              <button type="button" onClick={() => setShowUpgradeSignInDialog(true)} className="underline underline-offset-3 hover:text-foreground transition-colors cursor-pointer">
                Sign in
              </button>
              {" "}to upgrade your plan.
            </p>
          )}
          <p className="text-xs text-center text-muted-foreground/60 mt-2">
            <RocketIcon className="size-3 inline-block align-text-top mr-1" />
            <span className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors" onClick={() => toast("Ultra is coming soon with maximum AI limits and more.")}>
              Ultra tier
            </span>{" "}coming soon with maximum AI limits.
          </p>
        </DialogContent>
      </Dialog>

      <SignInDialog
        open={showUpgradeSignInDialog}
        onOpenChange={setShowUpgradeSignInDialog}
        title="Sign in to continue"
        description="Sign in to download your document and unlock higher limits."
      />

      <Dialog open={deleteTargetIds !== null} onOpenChange={(open: boolean) => { if (!open) setDeleteTargetIds(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {deleteTargetIds?.length === 1 ? "Delete block?" : `Delete ${deleteTargetIds?.length ?? ""} blocks?`}
            </DialogTitle>
            <DialogDescription>
              {deleteTargetIds?.length === 1
                ? "Are you sure you want to delete this block? You can undo this deletion."
                : `Are you sure you want to delete these ${deleteTargetIds?.length} blocks? You can undo this deletion.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTargetIds(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDeleteBlocks}>
              <TrashIcon data-icon="inline-start" />
              {deleteTargetIds?.length === 1 ? "Delete" : `Delete (${deleteTargetIds?.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DownloadDialog
        open={showDownloadDialog}
        onOpenChange={setShowDownloadDialog}
        compressionEnabled={dialogCompressionEnabled}
        compressionLevel={dialogCompressionLevel}
        onCompressionChange={(enabled, level) => {
          setDialogCompressionEnabled(enabled)
          setDialogCompressionLevel(level)
        }}
        onDownload={handleConfirmDownload}
        disabled={compile.isPending || isUploadingImages}
      />

      <Dialog open={showDocxLimitDialog} onOpenChange={setShowDocxLimitDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Weekly DOCX export limit reached</DialogTitle>
            <DialogDescription>
              You've used all 200 DOCX exports for this week. The limit resets on Monday.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button variant="default" size="lg" className="justify-center gap-2" onClick={() => setShowDocxLimitDialog(false)}>
              Got it
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showDraftLimitDialog} onOpenChange={setShowDraftLimitDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Document limit reached</DialogTitle>
            <DialogDescription>
              You've reached the maximum number of saved documents for anonymous users. Sign in to save more.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button variant="default" size="lg" className="justify-center gap-2" onClick={() => { setShowDraftLimitDialog(false); setShowUpgradeSignInDialog(true) }}>
              <SignInIcon className="size-4" />
              Sign in
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center">
            Your documents are stored in the cloud. Sign in to keep them across devices.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog open={proposedFixes !== null && proposedFixes.length > 0} onOpenChange={(open: boolean) => { if (!open) useCompileStore.getState().setProposedFixes(null) }}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>AI Suggested Fixes</DialogTitle>
            <DialogDescription>
              Review the proposed fixes before applying them
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto space-y-3 py-2">
            {proposedFixes?.map((fix, i) => (
              <div key={fix.blockId} className="rounded-lg border bg-card text-card-foreground shadow-xs p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Fix #{i + 1}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground whitespace-pre-wrap font-mono bg-muted/30 rounded-md p-2 border">
                  {fix.explanation}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t">
            <Button variant="outline" size="sm" onClick={handleRejectFixes}>
              <XIcon weight="regular" className="size-3.5" />
              Discard
            </Button>
            <Button variant="default" size="sm" onClick={handleApplyFixes}>
              <CheckIcon className="size-3.5" />
              Apply {proposedFixes?.length} fix{proposedFixes?.length !== 1 ? "es" : ""}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={globalFixError !== null} onOpenChange={(open: boolean) => { if (!open) useCompileStore.getState().setGlobalFixError(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>AI Could Not Fix This Error</DialogTitle>
            <DialogDescription>
              The error appears to be in the document structure, not in a specific block.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground font-mono whitespace-pre-wrap bg-muted/30 rounded-md p-3 border">
            {globalFixError}
          </p>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => useCompileStore.getState().setGlobalFixError(null)}>
              <XIcon weight="regular" className="size-3.5" />
              Dismiss
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {isAiFixing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <CursorIcon className="size-8 animate-pulse text-amber-500" />
            <p className="text-sm font-medium text-muted-foreground">AI is analyzing the error and suggesting fixes...</p>
          </div>
        </div>
      )}

      <TemplatePicker
        open={templatePickerOpen}
        onOpenChange={setTemplatePickerOpen}
        onSelect={(template) => {
          Analytics.templateSelected(template.id)
          handleNewDraft(template)
        }}
        onDeleteCustom={async (template) => {
          await deleteCustomTemplate(template.id)
          setCustomTemplates((prev) => prev.filter(t => t.id !== template.id))
        }}
        customTemplates={customTemplates}
      />

      <SaveTemplateDialog
        open={saveTemplateOpen}
        onOpenChange={setSaveTemplateOpen}
        showMarketplaceOption
        isPremium={userPlan === "premium"}
        onUpgrade={() => setShowUpgradeDialog("templates")}
      />

      <ImportDialog
        open={importDialogOpen}
        fileName={importDialogRef.current?.fileName ?? ""}
        fileType={importDialogRef.current?.fileType ?? "pdf"}
        summary={importDialogRef.current?.summary ?? ""}
        onNewDraft={() => {
          setImportDialogOpen(false)
          importDialogRef.current?.onNewDraft()
        }}
        onAppend={() => {
          setImportDialogOpen(false)
          importDialogRef.current?.onAppend()
        }}
        onCancel={() => {
          setImportDialogOpen(false)
        }}
      />

      <DocumentImportReviewDialog
        open={pdfImport !== null}
        file={pdfImport?.file as File}
        result={pdfImport?.result as DocumentImportResult}
        limits={getPdfImportLimits(userPlan)}
        onCancel={() => {
          if (pdfImport) releaseImportPreviews(pdfImport.result.items)
          setPdfImport(null)
        }}
        onRetryPage={userPlan !== "anonymous" ? retryPdfImportPage : undefined}
        cloudOcrPages={pdfImport?.result.source === "pdf" ? pdfImport.result.pages.filter((page) => page.engine === "failed").map((page) => page.number) : []}
        onCloudOcr={userPlan !== "anonymous" ? requestCloudOcr : undefined}
        onNewDraft={(items, options) => applyPdfImport(items, "new", options)}
        onAppend={(items, options) => applyPdfImport(items, "append", options)}
      />

      {userPlan !== "anonymous" && (
        <OnboardingTour
          ready={isLoaded && !loading}
          canAddBlocks={tourCanAddBlocks}
          canChat={userPlan !== "anonymous"}
          open={tourOpen}
          onOpenChange={setTourOpen}
          onEnd={openSignupUpgrade}
          onStepActive={handleTourStepActive}
          autoStart={isDesktop}
        />
      )}

    </div>
  )
}
