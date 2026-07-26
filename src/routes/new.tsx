import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState, useRef, useCallback, useEffect, useMemo } from "react"
import { useDraft } from "@/lib/use-draft"
import { useBreakpoint } from "@/lib/use-media-query"
import { getMaxDrafts, deleteCachedChatSession } from "@/lib/draft-storage"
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
import { MagnifyingGlassIcon, SlidersIcon, SunIcon, MoonIcon, MonitorIcon, ListIcon, FileTextIcon, ClockIcon, DotsSixVerticalIcon, XIcon, DotsThreeIcon, ClockCounterClockwiseIcon, DownloadSimpleIcon, PlusIcon, BookIcon, SignInIcon, CheckIcon, TrashIcon, SparkleIcon, SquaresFourIcon, ChatTextIcon, PencilIcon, CheckSquareIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ColorPicker } from "@/components/ui/color-picker"
import { EditorMenubar } from "@/components/editor-menubar"
import { MacosToolbar } from "@/components/macos-toolbar"
import { TerminalPanel, type TerminalPanelHandle } from "@/components/terminal-panel"

import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { AccountSettings } from "@/components/account-settings"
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
import type { Block, BlockType, ImageBlockData, BarChartBlockData } from "@/types/block"
import { getDefaultBlockName, getDefaultData } from "@/types/block"
import { useUserDefaults } from "@/lib/user-defaults"
import type { BlockDefaultsMap } from "@/lib/user-defaults"
import { SortableBlock, BlockCardContent, icons, labels as blockLabels, getPreview } from "@/components/sortable-block"
import { BlockPickerPopover } from "@/components/block-picker-popover"
import { BlockPickerDock } from "@/components/block-picker-dock"
import { BlockEditor } from "@/components/block-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { motion, AnimatePresence } from "motion/react"

import { AgentChat } from "@/components/agent-chat"
import { useCompile, useExportDocx } from "@/lib/use-compile"
import { toast } from "sonner"
import { getTypstSource, type PdfOptions } from "@/lib/api"
import { getApiUrl } from "@/lib/api-url"
import { createCheckoutSession } from "@/lib/payments"
import { getStorage, desktopOpenFile, desktopSaveAs, isTauriEnv, exportToUnderleafBlob, downloadBlob, importFromUnderleafFile } from "@/lib/storage-adapter"

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
import { validateBlocks, validatePdfOptions, validateImageFile, validatePdfFile, validateDocxFile, isImageFile } from "@/lib/validation"
import { enrichImageBlock } from "@/lib/ocr"
import { isCodeFile, EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { CompileError, type TypstDiagnostic } from "@/lib/typst"
import type { BlockCulprit } from "@/lib/compile-diagnostics"
import { TemplatePicker } from "@/components/template-picker"
import { SaveTemplateDialog } from "@/components/save-template-dialog"
import { ImportDialog } from "@/components/import-dialog"
import { extractTextFromPdf } from "@/lib/pdf-extract"
import { extractDocx } from "@/lib/docx-extract"
import { loadCustomTemplates, deleteCustomTemplate, setUseRemoteStorage, migrateLocalTemplates } from "@/lib/template-storage"
import { setSyncEnabled, loginSync, migrateLocalDrafts } from "@/lib/draft-sync"
import { usePrivacySettings } from "@/lib/use-privacy-settings"
import type { TemplateDefinition } from "@/types/template"
import { ShareDialog } from "@/components/share-dialog"
import { CommentsPanel } from "@/components/comments-panel"
import { fetchSharedDraftContent, resolveShareToken } from "@/lib/sharing"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; upgrade?: string; share?: string } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
    if (typeof search.share === "string") result.share = search.share
    return result
  },
  component: NewAssignment,
})

function findBlockById(blocks: Block[], id: string): Block | undefined {
  return blocks.find(b => b.id === id)
}

function DragOverlayContent({ blockId, blocks }: { blockId: string; blocks: Block[] }) {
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


function MobileAuthButton({ showUpgrade }: { showUpgrade?: boolean }) {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) {
    return (
      <Button variant="secondary" size="sm" className="rounded-full gap-1.5" onClick={() => { Analytics.signInClicked("mobile"); window.location.href = "/api/auth/google" }}>
        <SignInIcon className="size-3.5" />
        <span>Sign In</span>
      </Button>
    )
  }
  return (
    <AccountSettings defaultOpen={showUpgrade}>
      <Button variant="secondary" size="icon-sm" className="rounded-full">
        <Avatar className="size-4">
          {user.avatar_url ? (
            <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
          ) : (
            <AvatarFallback className="text-[8px]">{user.email.charAt(0).toUpperCase()}</AvatarFallback>
          )}
        </Avatar>
      </Button>
    </AccountSettings>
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
  const { draft: requestedDraftId, upgrade, share: shareToken } = Route.useSearch()
  const showUpgrade = upgrade === "1"
  const navigate = useNavigate()
  const { user, effectiveUserId } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const { isLoaded, draftId, blocks, setBlocks, selectedId, setSelectedId, title, setTitle, pdfOptions, setPdfOptions, variables, setVariables, agentSessionId, setAgentSessionId, recentDrafts, switchDraft, createNewDraft, deleteDraft, undo, redo, canUndo, canRedo, pushUndo, saveNow, versions, loadVersions, restoreVersion } = useDraft(requestedDraftId, userPlan)
  const { draftSync, setDraftSync } = usePrivacySettings()
  const isDesktop = useBreakpoint("desktop")

  const [leftPanelWidth, setLeftPanelWidth] = useState(() => {
    if (typeof window === "undefined") return 320
    const stored = localStorage.getItem("panel-left-width")
    if (!stored) return 320
    return Math.max(240, Math.min(window.innerWidth * 0.35, Number(stored)))
  })
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    if (typeof window === "undefined") return 480
    const stored = localStorage.getItem("panel-right-width")
    if (!stored) return 480
    return Math.max(360, Math.min(window.innerWidth * 0.45, Number(stored)))
  })

  const [leftSidebarTab, setLeftSidebarTab] = useState<"blocks" | "history">("blocks")
  const [chatSessions, setChatSessions] = useState<{ id: string; title: string; updatedAt?: string | number }[]>([])
  const [isLoadingChatSessions, setIsLoadingChatSessions] = useState(false)
  const [chatSearch, setChatSearch] = useState("")
  const [renamingSession, setRenamingSession] = useState<{ id: string; title: string } | null>(null)
  const [renameInput, setRenameInput] = useState("")
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null)
  const [showBlockDock, setShowBlockDock] = useState(() => {
    if (typeof window === "undefined") return true
    return localStorage.getItem("show-block-dock") !== "false"
  })
  useEffect(() => {
    localStorage.setItem("show-block-dock", String(showBlockDock))
  }, [showBlockDock])

  const DEFAULT_PINNED_TYPES: BlockType[] = [
    "cover", "toc", "section", "appendix", "pagebreak", "hr",
    "code", "image", "table", "math", "barchart", "problem",
    "callout", "blockquote", "definition", "list", "footnote",
  ]

  const [pinnedBlockTypes, setPinnedBlockTypes] = useState<BlockType[]>(() => {
    if (typeof window === "undefined") return DEFAULT_PINNED_TYPES
    try {
      const stored = localStorage.getItem("pinned-block-types")
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {}
    return DEFAULT_PINNED_TYPES
  })
  useEffect(() => {
    localStorage.setItem("pinned-block-types", JSON.stringify(pinnedBlockTypes))
  }, [pinnedBlockTypes])

  const togglePinnedType = useCallback((type: BlockType) => {
    setPinnedBlockTypes((prev) =>
      prev.includes(type)
        ? prev.filter((t) => t !== type)
        : [...prev, type],
    )
  }, [])

  const skipAutoSelectRef = useRef(false)

  const agentSessionIdRef = useRef(agentSessionId)
  agentSessionIdRef.current = agentSessionId

  const loadChatSessions = useCallback(async () => {
    setIsLoadingChatSessions(true)
    try {
      const res = await fetch(getApiUrl("/api/sessions"), {
        headers: { "x-user-id": effectiveUserId },
      })
      if (res.ok) {
        const sessions = await res.json()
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
  const pdfUrlRef = useRef<string | null>(null)
  const lastCompiledBlockHashesRef = useRef<Map<string, string>>(new Map())

  function recordCompiledHashes(bs: Block[]) {
    const hashes = new Map<string, string>()
    for (const b of bs) {
      const hash = JSON.stringify({ data: { ...b.data, file: undefined, preview: undefined }, disabled: b.disabled })
      hashes.set(b.id, hash)
    }
    lastCompiledBlockHashesRef.current = hashes
  }

  const handleAbortCompile = useCallback(() => {
    compileAbortControllerRef.current?.abort()
  }, [])

  useEffect(() => {
    return () => {
      compileAbortControllerRef.current?.abort()
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
    }
  }, [])

  useEffect(() => {
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
    pdfUrlRef.current = null
    setPdfUrl(null)
    setError(null)
    setCulprits(null)
  }, [draftId])



  function countBlocks(bs: Block[]): number {
    return bs.length
  }

  function countImages(bs: Block[]): number {
    return bs.filter(b => b.type === "image").length
  }

  function canAddImages(current: Block[], adding: number): boolean {
    if (userPlan === "premium") return true
    const limit = userPlan === "free" ? 30 : 10
    if (countImages(current) + adding > limit) {
      setShowUpgradeDialog("images")
      return false
    }
    return true
  }

  function getBlockLimit(): number {
    if (userPlan === "premium") return Infinity
    return 50
  }

  function canAddBlocks(current: Block[], adding: number): boolean {
    const limit = getBlockLimit()
    if (limit === Infinity) return true
    const total = countBlocks(current) + adding
    if (total > limit) {
      setShowUpgradeDialog("blocks")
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
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [culprits, setCulprits] = useState<BlockCulprit[] | null>(null)
  const [checkedBlocks, setCheckedBlocks] = useState<Set<string>>(new Set())
  const [selectionMode, setSelectionMode] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [showUpgradeDialog, setShowUpgradeDialog] = useState<string | null>(null)
  const [showDownloadLimitDialog, setShowDownloadLimitDialog] = useState(false)
  const [showDraftLimitDialog, setShowDraftLimitDialog] = useState(false)
  const [blockSearch, setBlockSearch] = useState("")
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [restoredVersionId, setRestoredVersionId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shareDialogOpen, setShareDialogOpen] = useState(false)
  const [rightPanelTab, setRightPanelTab] = useState<"preview" | "comments">("preview")
  const [permission, setPermission] = useState<string>("owner")
  const [sharedByOwner, setSharedByOwner] = useState<{ id: string; name: string | null; email: string; avatarUrl: string | null } | null>(null)
  const [commentCounts] = useState<Record<string, number>>({})

  const handleSaveAsTemplate = useCallback(() => {
    setSaveTemplateOpen(true)
  }, [])
  const [compileKey, setCompileKey] = useState(0)
  const [aiFixing, setAiFixing] = useState(false)
  const [proposedFixes, setProposedFixes] = useState<Array<{ blockId: string; updatedData: Record<string, unknown>; explanation: string }> | null>(null)
  const [globalFixError, setGlobalFixError] = useState<string | null>(null)
  const [compileDiagnostics, setCompileDiagnostics] = useState<TypstDiagnostic[]>([])
  const [compileElapsedMs, setCompileElapsedMs] = useState(0)
  const [showTerminal, setShowTerminal] = useState(false)
  const terminalRef = useRef<TerminalPanelHandle>(null)
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks
  const underleafInputRef = useRef<HTMLInputElement>(null)
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const docxInputRef = useRef<HTMLInputElement>(null)
  const [centerTab, setCenterTab] = useState<"editor" | "agent">("editor")
  const [previewOpen, setPreviewOpen] = useState(false)
  const [hasUnviewedCompile, setHasUnviewedCompile] = useState(false)
  const [importDialogOpen, setImportDialogOpen] = useState(false)
  const importDialogRef = useRef<{
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  } | null>(null)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)
  const [customTemplates, setCustomTemplates] = useState<TemplateDefinition[]>([])

  const openTemplatePicker = useCallback(() => {
    loadCustomTemplates().then(setCustomTemplates).catch(() => {})
    setTemplatePickerOpen(true)
  }, [])


  const [agentStatus, setAgentStatus] = useState<"idle" | "thinking" | "waiting">("idle")
  const setAgentStatusWrapped = useCallback((status: "idle" | "thinking" | "waiting" | "compiling") => {
    setAgentStatus(status === "compiling" ? "thinking" : status)
  }, [])
  const [showBlocksOverlay, setShowBlocksOverlay] = useState(false)
  const [mobileBlocksOpen, setMobileBlocksOpen] = useState(false)
  const [hasUnviewedBlocks, setHasUnviewedBlocks] = useState(false)
  const [hasUnviewedAgentMessage, setHasUnviewedAgentMessage] = useState(false)
  const [hasUnviewedEditorSelection, setHasUnviewedEditorSelection] = useState(false)
  const lastBlocksRef = useRef(blocks)
  const agentUpdateStartRef = useRef(0)
  const lastSelectedIdRef = useRef(selectedId)
  const prevAgentStatusRef = useRef(agentStatus)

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
    const stored = localStorage.getItem(`underleaf:centerTab:${draftId}`) as "editor" | "agent" | null
    if (stored) {
      setCenterTab(stored)
    }
  }, [isLoaded, draftId])

  useEffect(() => {
    if (!isLoaded) return
    localStorage.setItem(`underleaf:centerTab:${draftId}`, centerTab)
  }, [centerTab, draftId, isLoaded])

  useEffect(() => {
    loadCustomTemplates().then(setCustomTemplates).catch(() => {})
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    const isAuth = user !== null
    setUseRemoteStorage(isAuth)
    setSyncEnabled(isAuth && draftSync)
    if (isAuth) {
      migrateLocalTemplates().catch(() => {})
      migrateLocalDrafts().catch(() => {})
      loginSync().catch(() => {})
    }
  }, [user, isLoaded, draftSync])

  useEffect(() => {
    if (!shareToken || !user) return
    ;(async () => {
      const info = await resolveShareToken(shareToken)
      if (!info) {
        toast.error("Share link is invalid or expired")
        return
      }
      setPermission(info.permission)
      setSharedByOwner(info.owner)
      const content = await fetchSharedDraftContent(shareToken)
      if (content) {
        const { _permission, _sharedBy, ...draftData } = content as Record<string, unknown>
        setTitle(String(draftData.title ?? "Untitled"))
        if (draftData.blocks) {
          setBlocks(draftData.blocks as Block[])
        }
        if (draftData.selectedId) setSelectedId(draftData.selectedId as string)
        if (draftData.pdfOptions) setPdfOptions(draftData.pdfOptions as any)
      }
    })()
  }, [shareToken, user])

  const openImportDialogRef = useRef<((params: {
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  }) => void) | null>(null)
  const handleImportPdfRef = useRef<((file: File) => Promise<void>) | null>(null)
  const handleImportDocxRef = useRef<((file: File) => Promise<void>) | null>(null)

  const activeBlocks = blocks.filter(b => !b.disabled)
  const coverBlock = useMemo(() => blocks.find(b => b.type === "cover" && !b.disabled), [blocks])
  const currentSourceCode = getTypstSource(title, activeBlocks, pdfOptions, variables)

  const compile = useCompile()
  const exportDocx = useExportDocx()

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnterBlocks = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      setIsDraggingFile(true)
    }
  }, [])

  const handleDragLeaveBlocks = useCallback((e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDraggingFile(false)
  }, [])

  const handleDragOverBlocks = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
    }
  }, [])

  const handleDropOnBlocks = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDraggingFile(false)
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
          await switchDraft(newId)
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
      } catch {
        errors.push(`${file.name}: Failed to read file`)
      }
    }

    const imageFiles = files.filter((f) => isImageFile(f))
    for (const file of imageFiles) {
      const error = validateImageFile(file)
      if (error) {
        errors.push(`${file.name}: ${error}`)
        continue
      }
      const id = crypto.randomUUID()
      const preview = URL.createObjectURL(file)
      const imgName = file.name.replace(/\.[^.]+$/, "")
      newBlocks.push({ id, type: "image" as const, data: { file, preview, caption: "", width: "100%" }, name: imgName })
      Analytics.imageUploaded()

      const isAuth = Boolean(user && user.plan !== "anonymous")
      enrichImageBlock(file, isAuth).then((meta) => {
        if (meta.description || meta.ocrText) {
          setBlocks((prev) => prev.map((b) => b.id === id && b.type === "image" ? { ...b, data: { ...b.data, ...meta } } as Block : b))
        }
      }).catch(() => {})
    }

    if (newBlocks.length === 0) {
      toast.error(errors[0] || "Drop code, image, PDF, Word, or .underleaf files only")
      return
    }
    const imageCount = newBlocks.filter(b => b.type === "image").length
    if (imageCount > 0 && !canAddImages(blocks, imageCount)) return
    pushUndo()
    setBlocks((prev) => {
      if (!canAddBlocks(prev, newBlocks.length)) return prev
      return [...prev, ...newBlocks]
    })
    setSelectedId(newBlocks[0].id)
    if (errors.length > 0) {
      toast.error(`${errors.length} file(s) skipped: ${errors[0]}`)
    }
  }, [pushUndo, blocks, userPlan])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(event.active.id.toString())
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveId(null)
  }, [])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return

    const activeId = active.id as string
    const overId = over.id as string

    pushUndo()
    setBlocks((prev) => {
      const oldIdx = prev.findIndex((b) => b.id === activeId)
      const newIdx = prev.findIndex((b) => b.id === overId)
      if (oldIdx === -1 || newIdx === -1) return prev
      const result = [...prev]
      const [removed] = result.splice(oldIdx, 1)
      result.splice(newIdx, 0, removed)
      return result
    })
    Analytics.blockReordered(blocks.length)
  }, [pushUndo, blocks.length])

  const canEdit = permission === "owner" || permission === "edit"

  const updateBlock = useCallback((id: string, data: Record<string, unknown>) => {
    if (!canEdit) return
    setBlocks((prev) => updateBlockData(prev, id, data))
  }, [canEdit])

  const updateBlockData = useCallback((blocks: Block[], id: string, data: Record<string, unknown>): Block[] => {
    return blocks.map((b) => {
      if (b.id === id) return { ...b, data: { ...b.data, ...data } as Block["data"] }
      return b
    })
  }, [])

  const renameBlock = useCallback((id: string, name: string) => {
    pushUndo()
    setBlocks((prev) => prev.map((b) => b.id === id ? { ...b, name } : b))
  }, [pushUndo])

  const removeBlock = useCallback((id: string) => {
    pushUndo()
    const block = blocks.find(b => b.id === id)
    setSelectedId((prev) => prev === id ? null : prev)
    setCheckedBlocks((prev) => { const next = new Set(prev); next.delete(id); return next })
    setBlocks((prev) => removeBlockById(prev, id))
    if (block) Analytics.blockRemoved(block.type, blocks.length - 1)
  }, [blocks, pushUndo])

  const deleteCheckedBlocks = useCallback(() => {
    pushUndo()
    const ids = [...checkedBlocks]
    setSelectedId((prev) => ids.includes(prev!) ? null : prev)
    setCheckedBlocks(new Set())
    setBlocks((prev) => ids.reduce((acc, id) => removeBlockById(acc, id), prev))
  }, [pushUndo, checkedBlocks])

  const removeBlockById = useCallback((blocks: Block[], id: string): Block[] => {
    return blocks.filter(b => b.id !== id)
  }, [])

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

  const duplicateBlock = useCallback((id: string) => {
    const block = findBlockById(blocks, id)
    if (!block) return
    if (!canAddBlocks(blocks, 1)) return
    if (block.type === "image" && !canAddImages(blocks, 1)) return
    pushUndo()
    const newId = crypto.randomUUID() as string
    const duplicated: Block = {
      id: newId,
      type: block.type,
      name: block.name ? `${block.name} (copy)` : undefined,
      data: cloneBlockData(block.data, block.type),
    }
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id)
      if (idx === -1) return [...prev, duplicated]
      const result = [...prev]
      result.splice(idx + 1, 0, duplicated)
      return result
    })
    setSelectedId(newId)
    Analytics.blockAdded(block.type, blocks.length + 1)
  }, [blocks, pushUndo])

  const addBlock = useCallback((type: BlockType) => {
    if (!canAddBlocks(blocks, 1)) return
    if (type === "image" && !canAddImages(blocks, 1)) return
    pushUndo()
    const id = crypto.randomUUID()
    const defaults = blockDefaults[type as keyof BlockDefaultsMap] as Record<string, unknown> | undefined
    const data = defaults ? { ...getDefaultData(type), ...defaults } : getDefaultData(type)
    setBlocks((prev) => [...prev, { id, type, data, name: getDefaultBlockName(type) }])
    setSelectedId(id)
    Analytics.blockAdded(type, blocks.length + 1)
  }, [blocks, blockDefaults, pushUndo])

  const toggleBlockDisabled = useCallback((id: string) => {
    pushUndo()
    setBlocks((prev) => prev.map((b) => b.id === id ? { ...b, disabled: !b.disabled } : b))
  }, [pushUndo])

  const toggleCheck = useCallback((id: string) => {
    setCheckedBlocks((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const handleSelectAll = useCallback(() => {
    setSelectionMode(true)
    setCheckedBlocks(new Set(blocks.map((b) => b.id)))
  }, [blocks])

  const handleDeselectAll = useCallback(() => {
    setCheckedBlocks(new Set())
    setSelectionMode(false)
  }, [])

  const handleStartSelection = useCallback(() => {
    setSelectionMode(true)
    setCheckedBlocks(new Set())
  }, [])

  const handleLeftResizeStart = useCallback((e: React.MouseEvent) => {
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
      localStorage.setItem("panel-left-width", String(currentWidth))
    }

    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }, [leftPanelWidth])

  const handleRightResizeStart = useCallback((e: React.MouseEvent) => {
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
      localStorage.setItem("panel-right-width", String(currentWidth))
    }

    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }, [rightPanelWidth])

  const validateBlocksFn = useCallback(() => {
    return validateBlocks(blocks, pdfOptions.enforceMandatory)
  }, [blocks, pdfOptions.enforceMandatory])

  const validationErrors = useMemo(() => validateBlocksFn().errors, [validateBlocksFn])

  const modifiedBlocks = useMemo(() => {
    const hashes = lastCompiledBlockHashesRef.current
    if (hashes.size === 0) return new Set<string>()
    const modified = new Set<string>()
    for (const b of blocks) {
      const hash = JSON.stringify({ data: { ...b.data, file: undefined, preview: undefined }, disabled: b.disabled })
      if (hashes.get(b.id) !== hash) modified.add(b.id)
    }
    return modified
  }, [blocks, compileKey])

  const compilePdf = useCallback(async () => {
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    setError(null)
    setCulprits(null)
    try {
      const result = await compile.mutateAsync({ title, blocks, pdfOptions, variables, signal: controller.signal })
      setCompileDiagnostics(result.diagnostics)
      setCompileElapsedMs(result.elapsedMs)
      const blob = new Blob([result.pdf], { type: "application/pdf" })
      const url = URL.createObjectURL(blob)
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
      pdfUrlRef.current = url
      setPdfUrl(url)
      getStorage().saveVersionSnapshot(draftId, title, blocks, selectedId, pdfOptions)
      recordCompiledHashes(blocks)
      return url
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err
      }
      if (err instanceof CompileError) {
        setCompileDiagnostics((err as any).__diagnostics ?? [])
        setCompileElapsedMs((err as any).__elapsedMs ?? 0)
      }
      throw err
    }
  }, [title, blocks, pdfOptions, compile, draftId, selectedId])

  const handleAgentComplete = useCallback(async (latestBlocks: Block[], latestTitle: string, latestPdfOptions: PdfOptions) => {
    setCompileKey((k) => k + 1)
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    setError(null)
    try {
      const result = await compile.mutateAsync({ title: latestTitle, blocks: latestBlocks, pdfOptions: latestPdfOptions, variables, signal: controller.signal })
      setCompileDiagnostics(result.diagnostics)
      setCompileElapsedMs(result.elapsedMs)
      const blob = new Blob([result.pdf], { type: "application/pdf" })
      const url = URL.createObjectURL(blob)
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
      pdfUrlRef.current = url
      setPdfUrl(url)
      getStorage().saveVersionSnapshot(draftId, latestTitle, latestBlocks, selectedId, latestPdfOptions)
      recordCompiledHashes(latestBlocks)
      return { success: true }
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { success: false, error: "Compilation aborted" }
      }
      if (err instanceof CompileError) {
        setCompileDiagnostics((err as any).__diagnostics ?? [])
        setCompileElapsedMs((err as any).__elapsedMs ?? 0)
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined
      const fullError = details || message
      setError(fullError)
      return { success: false, error: fullError }
    }
  }, [compile, draftId, selectedId])

  const handleCompile = useCallback(async () => {
    if (compile.isPending) {
      handleAbortCompile()
      return
    }
    setCompileKey((k) => k + 1)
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
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    Analytics.compileStarted()
    try {
      const start = performance.now()
      await compilePdf()
      Analytics.compileSucceeded(performance.now() - start)
      if (!previewOpen) {
        setHasUnviewedCompile(true)
      }
      toast.success("PDF generated")
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      Analytics.compileFailed(err instanceof CompileError ? err.constructor.name : "Unknown")

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const diagnosis = await diagnoseCompilationErrors(blocks, title, pdfOptions)

        if (diagnosis.nonBlockError) {
          setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          setCulprits(diagnosis.culprits)
          setError(details || message)
        } else {
          setError(details || message)
          setCulprits(null)
        }
      } catch {
        setError(details || message)
        setCulprits(null)
      }
    }
  }, [compilePdf, validateBlocksFn, pdfOptions, title, previewOpen, blocks])

  const handleAgentRejectChanges = useCallback((revertedBlocks: Block[], revertedTitle: string, revertedPdfOptions: PdfOptions) => {
    pushUndo()
    setCompileKey((k) => k + 1)
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller
    setError(null)
    setCulprits(null)
    compile.mutateAsync({ title: revertedTitle, blocks: revertedBlocks, pdfOptions: revertedPdfOptions, variables, signal: controller.signal })
      .then((result) => {
        setCompileDiagnostics(result.diagnostics)
        setCompileElapsedMs(result.elapsedMs)
        const blob = new Blob([result.pdf], { type: "application/pdf" })
        const url = URL.createObjectURL(blob)
        if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
        pdfUrlRef.current = url
        setPdfUrl(url)
        getStorage().saveVersionSnapshot(draftId, revertedTitle, revertedBlocks, selectedId, revertedPdfOptions)
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return
        if (err instanceof CompileError) {
          setCompileDiagnostics((err as any).__diagnostics ?? [])
          setCompileElapsedMs((err as any).__elapsedMs ?? 0)
        }
      })
  }, [pushUndo, compile, draftId, selectedId])

  const handleFixWithAi = useCallback(async () => {
    if (!error) return
    Analytics.aiFixRequested()
    setAiFixing(true)
    setProposedFixes(null)
    setGlobalFixError(null)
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
        setGlobalFixError(data.globalError)
      } else if (data.fixes && data.fixes.length > 0) {
        setProposedFixes(data.fixes)
      } else {
        toast.info("AI couldn't determine a fix. Try reviewing the error manually.")
      }
    } catch (err: any) {
      const msg = err?.message || "AI fix request failed"
      toast.error(msg)
    } finally {
      setAiFixing(false)
    }
  }, [error, culprits, blocks])

  const handleApplyFixes = useCallback(() => {
    if (!proposedFixes) return
    for (const fix of proposedFixes) {
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === fix.blockId ? { ...b, data: fix.updatedData as any } : b
        )
      )
    }
    setProposedFixes(null)
    setError(null)
    setCulprits(null)
    toast.success(`Applied ${proposedFixes.length} fix(es)`)
  }, [proposedFixes, setBlocks])

  const handleRejectFixes = useCallback(() => {
    setProposedFixes(null)
    setGlobalFixError(null)
  }, [])

  const handleNewDraft = useCallback((templateOrId?: string | TemplateDefinition) => {
    if (!user && recentDrafts.length >= getMaxDrafts("anonymous")) {
      Analytics.draftLimitHit()
      setShowDraftLimitDialog(true)
      return
    }
    const tid = typeof templateOrId === "object" ? templateOrId.id : templateOrId || "blank"
    Analytics.templateChanged(tid)
    createNewDraft(templateOrId)
  }, [user, recentDrafts, createNewDraft])

  const handleCompileAndDownload = useCallback(async () => {
    if (!user) {
      const key = "underleaf:downloadCount"
      const raw = localStorage.getItem(key)
      const count = raw ? parseInt(raw, 10) : 0
      if (count >= 10) {
        Analytics.downloadLimitHit()
        setShowDownloadLimitDialog(true)
        return
      }
      localStorage.setItem(key, String(count + 1))
    }

    setCompileKey((k) => k + 1)
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data")
      return
    }
    const pdfErrors = validatePdfOptions(pdfOptions)
    if (Object.keys(pdfErrors).length > 0) {
      toast.error(`PDF settings error: ${Object.values(pdfErrors)[0]}`)
      return
    }
    if (!title.trim()) {
      toast.error("Document title is required")
      return
    }
    Analytics.compileStarted()
    try {
      const start = performance.now()
      const url = await compilePdf()
      Analytics.compileSucceeded(performance.now() - start)
      Analytics.exportPdf()
      const a = document.createElement("a")
      a.href = url
      a.download = `${title.replace(/\s+/g, "_")}.pdf`
      a.click()
      toast.success("PDF downloaded")
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      Analytics.compileFailed(err instanceof CompileError ? err.constructor.name : "Unknown")

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const diagnosis = await diagnoseCompilationErrors(blocks, title, pdfOptions)

        if (diagnosis.nonBlockError) {
          setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          setCulprits(diagnosis.culprits)
          setError(details || message)
        } else {
          setError(details || message)
          setCulprits(null)
        }
      } catch {
        setError(details || message)
        setCulprits(null)
      }
    }
  }, [compilePdf, title, validateBlocksFn, pdfOptions, blocks, user])

  const handleRunCodeBlock = useCallback(async (blockId: string, code: string, language: string, args: string) => {
    if (!isTauriEnv()) return
    try {
      const { invoke } = await import("@tauri-apps/api/core")
      await invoke("run_code_block", { blockId, code, language, args })
      setShowTerminal(true)
    } catch (err: any) {
      toast.error(err?.toString() || "Failed to run code block")
    }
  }, [])

  const handleExportDocx = useCallback(async () => {
    if (userPlan !== "premium") {
      setShowUpgradeDialog("export")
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
      toast.success("Word document downloaded")
    } catch (err: any) {
      toast.error(err?.message || "Word export failed")
      Analytics.compileFailed("ExportError")
    }
  }, [title, blocks, pdfOptions, exportDocx, validateBlocksFn])

  const handleExportUnderleaf = useCallback(async () => {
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
    }
  }, [blocks, title, pdfOptions])

  const openImportDialog = useCallback((params: {
    fileName: string
    fileType: "underleaf" | "pdf" | "docx"
    summary: string
    onNewDraft: () => void
    onAppend: () => void
  }) => {
    importDialogRef.current = params
    setImportDialogOpen(true)
  }, [])
  openImportDialogRef.current = openImportDialog

  const handleImportUnderleaf = useCallback(async (file: File) => {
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
          await switchDraft(newId)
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
    }
  }, [switchDraft, pushUndo])

  const handleImportPdf = useCallback(async (file: File) => {
    const validationError = validatePdfFile(file)
    if (validationError) {
      toast.error(validationError)
      return
    }
    const loadingToast = toast.loading("Extracting text from PDF...")
    try {
      const result = await extractTextFromPdf(file)
      toast.dismiss(loadingToast)
      if (result.pages.length === 0) {
        toast.error("No text could be extracted from this PDF")
        return
      }
      const newBlocks: Block[] = result.pages.map((page) => ({
        id: crypto.randomUUID(),
        type: "section" as const,
        name: `Page ${page.pageNumber}`,
        data: {
          heading: page.pageNumber === 1 && result.title ? result.title : `Page ${page.pageNumber}`,
          content: page.text,
          level: 1,
        },
      }))
      Analytics.fileImported("pdf", newBlocks.length)
      const totalWords = result.pages.reduce((sum, p) => sum + p.text.split(/\s+/).filter(Boolean).length, 0)
      const fileName = file.name
      const summary = `${result.totalPages} page(s) · ~${totalWords.toLocaleString()} words extracted`
      openImportDialogRef.current?.({
        fileName,
        fileType: "pdf",
        summary,
        onNewDraft: async () => {
          const newId = crypto.randomUUID()
          const storage = getStorage()
          await storage.save(newId, result.title, pdfOptions, newBlocks, null, undefined, undefined)
          await switchDraft(newId)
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
          toast.success(`Appended ${newBlocks.length} section(s) from "${fileName}"`)
        },
      })
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.error(err?.message || "Failed to import PDF")
    }
  }, [pdfOptions, switchDraft, pushUndo])
  handleImportPdfRef.current = handleImportPdf

  const handleImportDocx = useCallback(async (file: File) => {
    const validationError = validateDocxFile(file)
    if (validationError) {
      toast.error(validationError)
      return
    }
    const loadingToast = toast.loading("Converting Word document...")
    try {
      const result = await extractDocx(file)
      toast.dismiss(loadingToast)
      if (result.sections.length === 0) {
        toast.error("No content could be extracted from this Word document")
        return
      }
      const totalWords = result.sections.reduce((sum, s) => sum + s.content.split(/\s+/).filter(Boolean).length, 0)
      const fileName = file.name
      const summary = `${result.sections.length} section(s) · ~${totalWords.toLocaleString()} words extracted`
      const newBlocks: Block[] = result.sections.map((section) => ({
        id: crypto.randomUUID(),
        type: "section" as const,
        name: section.heading || `Section`,
        data: {
          heading: section.heading,
          content: section.content,
          level: 1,
        },
      }))
      Analytics.fileImported("docx", newBlocks.length)
      openImportDialogRef.current?.({
        fileName,
        fileType: "docx",
        summary,
        onNewDraft: async () => {
          const newId = crypto.randomUUID()
          const storage = getStorage()
          await storage.save(newId, result.title, pdfOptions, newBlocks, null, undefined, undefined)
          await switchDraft(newId)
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
          toast.success(`Appended ${newBlocks.length} section(s) from "${fileName}"`)
        },
      })
    } catch (err: any) {
      toast.dismiss(loadingToast)
      toast.error(err?.message || "Failed to import Word document")
    }
  }, [pdfOptions, switchDraft, pushUndo])
  handleImportDocxRef.current = handleImportDocx

  const handleOpenFileBrowser = useCallback(() => {
    underleafInputRef.current?.click()
  }, [])

  const handleOpenPdfFileBrowser = useCallback(() => {
    pdfInputRef.current?.click()
  }, [])

  const handleOpenDocxFileBrowser = useCallback(() => {
    docxInputRef.current?.click()
  }, [])

  const { theme, setTheme, resolvedTheme } = useTheme()

  const handleOpenVersionHistory = useCallback(() => {
    setVersionHistoryOpen(true)
    loadVersions()
    Analytics.versionHistoryOpened()
  }, [loadVersions])

  const handleOpenFile = useCallback(async () => {
    const path = await desktopOpenFile()
    if (!path) return
    await switchDraft(path)
  }, [switchDraft])

  const handleSaveAs = useCallback(async () => {
    const path = await desktopSaveAs(title)
    if (!path) return
    saveNow()
  }, [title, saveNow])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        ((e.target as HTMLElement).isContentEditable ?? false)

      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      const isWeb = !isTauriEnv()
      const allowNoModifier = isWeb && !isInput

      if (isCmdOrCtrl || allowNoModifier) {
        switch (e.key.toLowerCase()) {
          case "o":
            if (!isInput) {
              e.preventDefault()
              Analytics.keyboardShortcut("open_file")
              if (isTauriEnv()) {
                handleOpenFile()
              } else {
                handleOpenFileBrowser()
              }
            }
            break
          case "s":
            if (isCmdOrCtrl || !isInput) {
              e.preventDefault()
              if (e.shiftKey) {
                Analytics.keyboardShortcut("save_as")
                if (isTauriEnv()) {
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
            if (isCmdOrCtrl || !isInput) {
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
          case "n":
            if (!isInput) {
              e.preventDefault()
              Analytics.keyboardShortcut("new_draft")
              handleNewDraft()
            }
            break
          case "h":
            if (!isInput) {
              e.preventDefault()
              Analytics.keyboardShortcut("version_history")
              handleOpenVersionHistory()
            }
            break
          case "z":
            if (!isInput) {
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
            if (!isInput) {
              e.preventDefault()
              Analytics.keyboardShortcut("redo")
              redo()
            }
            break
          case "a":
            if (!isInput) {
              e.preventDefault()
              Analytics.keyboardShortcut("select_all")
              handleSelectAll()
            }
            break
        }
      } else if (!isInput) {
        if (e.key === "?") {
          e.preventDefault()
          Analytics.keyboardShortcut("help")
          window.open("/help", "_self")
        } else if ((e.key === "Delete" || e.key === "Backspace") && selectionMode && checkedBlocks.size > 0) {
          e.preventDefault()
          Analytics.keyboardShortcut("delete_selected")
          deleteCheckedBlocks()
        }
      }
    }

    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [undo, redo, saveNow, handleCompile, handleCompileAndDownload, handleNewDraft, handleOpenVersionHistory, createNewDraft, handleOpenFileBrowser, handleExportUnderleaf, handleOpenFile, handleSaveAs, handleSelectAll, selectionMode, checkedBlocks, deleteCheckedBlocks])

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable) return

      const items = e.clipboardData?.items
      if (!items) return

      const imageItems = Array.from(items).filter((item) => item.type.startsWith("image/"))
      if (imageItems.length === 0) return

      e.preventDefault()

      const newBlocks: Block[] = []
      for (const item of imageItems) {
        const file = item.getAsFile()
        if (!file) continue
        const error = validateImageFile(file)
        if (error) {
          toast.error(`Pasted image: ${error}`)
          continue
        }
        const id = crypto.randomUUID()
        const preview = URL.createObjectURL(file)
        newBlocks.push({ id, type: "image" as const, data: { file, preview, caption: "", width: "100%" }, name: "Pasted image" })

        const isAuth = Boolean(user && user.plan !== "anonymous")
        enrichImageBlock(file, isAuth).then((meta) => {
          if (meta.description || meta.ocrText) {
            setBlocks((prev) => prev.map((b) => b.id === id && b.type === "image" ? { ...b, data: { ...b.data, ...meta } } as Block : b))
          }
        }).catch(() => {})
      }

      if (newBlocks.length === 0) return

      if (!canAddImages(blocksRef.current, newBlocks.length)) return

      pushUndo()
      setBlocks((prev) => [...prev, ...newBlocks])
      setSelectedId(newBlocks[0].id)
      toast.success(`${newBlocks.length} image(s) pasted`)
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
    undo,
    redo,
    handleOpenVersionHistory,
    setPdfOptions,
    setTheme,
    handleSelectAll,
    handleDeselectAll,
    handleStartSelection,
    deleteCheckedBlocks,
  })
  menuHandlersRef.current = {
    addBlock,
    createNewDraft,
    handleOpenFile,
    handleOpenFileBrowser,
    saveNow,
    handleSaveAs,
    handleExportUnderleaf,
    handleCompile,
    handleCompileAndDownload,
    undo,
    redo,
    handleOpenVersionHistory,
    setPdfOptions,
    setTheme,
    handleSelectAll,
    handleDeselectAll,
    handleStartSelection,
    deleteCheckedBlocks,
  }

  useEffect(() => {
    if (!isTauriEnv()) return

    let unlisten: (() => void) | undefined
    let active = true

    ;(async () => {
      const { listen } = await import("@tauri-apps/api/event")
      if (!active) return
      unlisten = await listen<string>("menu-action", (event) => {
        const h = menuHandlersRef.current
        const action = event.payload
        if (action.startsWith("insert-")) {
          h.addBlock(action.slice("insert-".length) as BlockType)
          return
        }
        switch (action) {
          case "new-draft":
            h.createNewDraft(); break
          case "open-file":
            if (isTauriEnv()) {
              h.handleOpenFile()
            } else {
              h.handleOpenFileBrowser()
            }
            break
          case "save":
            h.saveNow(); break
          case "save-as":
            if (isTauriEnv()) {
              h.handleSaveAs()
            } else {
              h.handleExportUnderleaf()
            }
            break
          case "export-pdf":
            h.handleCompile(); break
          case "download-pdf":
            h.handleCompileAndDownload(); break
          case "undo":
            h.undo(); break
          case "redo":
            h.redo(); break
          case "version-history":
            h.handleOpenVersionHistory(); break
          case "show-source-tab":
            h.setPdfOptions((p: any) => ({ ...p, showSourceTab: !p.showSourceTab })); break
          case "show-agent-tab":
            h.setPdfOptions((p: any) => ({ ...p, showAgentTab: !p.showAgentTab })); break
          case "theme-light":
            h.setTheme("light"); break
          case "theme-dark":
            h.setTheme("dark"); break
          case "theme-system":
            h.setTheme("system"); break
          case "page-numbers":
            h.setPdfOptions((p: any) => ({ ...p, pageNumbers: !p.pageNumbers })); break
          case "header":
            h.setPdfOptions((p: any) => ({ ...p, header: !p.header })); break
          case "footer":
            h.setPdfOptions((p: any) => ({ ...p, footer: !p.footer })); break
          case "syntax-highlighting":
            h.setPdfOptions((p: any) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting })); break
          case "line-numbers":
            h.setPdfOptions((p: any) => ({ ...p, lineNumbers: !p.lineNumbers })); break
          case "start-selection":
            h.handleStartSelection(); break
          case "select-all":
            h.handleSelectAll(); break
          case "deselect-all":
            h.handleDeselectAll(); break
          case "delete-selected":
            h.deleteCheckedBlocks(); break
          case "help-center":
            window.open("/help", "_self"); break
          case "getting-started":
            window.open("/help/getting-started", "_self"); break
          case "block-types":
            window.open("/help/block-types", "_self"); break
          case "keyboard-shortcuts":
            window.open("/help/keyboard-shortcuts", "_self"); break
          case "about":
            window.open("/help/about", "_self"); break
          case "check-for-updates":
            import("@tauri-apps/plugin-updater").then(({ check }) => {
              check().then((update) => {
                if (update?.available) {
                  if (window.confirm(`Underleaf ${update.version} is available. Download and install now?`)) {
                    update.downloadAndInstall().then(() => {
                      alert("Update installed. Please restart the app.");
                    }).catch((e) => {
                      alert(`Failed to install update: ${e}`);
                    });
                  }
                } else {
                  alert("You're up to date!");
                }
              }).catch((e) => {
                alert(`Update check failed: ${e}`);
              });
            });
            break
        }
      })
      if (!active && unlisten) {
        unlisten()
        unlisten = undefined
      }
    })()

    return () => {
      active = false
      if (unlisten) {
        unlisten()
      }
    }
  }, [])

  const selected = isLoaded ? findBlockById(blocks, selectedId ?? "") : null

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

  function handleCommentBlock(blockId: string) {
    setSelectedId(blockId)
    setRightPanelTab("comments")
  }

  function renderBlockList(blockList: Block[]) {
    return blockList.map((block) => (
      <div key={block.id} data-block-id={block.id}>
        <SortableBlock
          block={block}
          isSelected={block.id === selectedId}
          onSelect={() => setSelectedId(block.id)}
          onRemove={() => removeBlock(block.id)}
          onDuplicate={() => duplicateBlock(block.id)}
          onRename={renameBlock}
          onToggleDisabled={() => toggleBlockDisabled(block.id)}
          onRunCodeBlock={isTauriEnv() ? (code, lang) => handleRunCodeBlock(block.id, code, lang, "") : undefined}
          showCheckbox={selectionMode}
          isChecked={checkedBlocks.has(block.id)}
          onToggleCheck={() => toggleCheck(block.id)}
          validationError={validationErrors[block.id]}
          isModified={modifiedBlocks.has(block.id)}
          commentCount={commentCounts[block.id] ?? 0}
          onComment={() => handleCommentBlock(block.id)}
        />
      </div>
    ))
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

  const handleDeleteSession = useCallback(async (session: { id: string; title?: string }) => {
    try {
      const delUrl = draftId ? `/api/sessions/${session.id}?draftId=${draftId}` : `/api/sessions/${session.id}`
      await fetch(getApiUrl(delUrl), {
        method: "DELETE",
        headers: { "x-user-id": effectiveUserId },
      })
    } catch {}
    setChatSessions((prev) => prev.filter((item) => item.id !== session.id))
    if (agentSessionId === session.id) setAgentSessionId(null)
    deleteCachedChatSession(session.id)
  }, [draftId, effectiveUserId, agentSessionId, setAgentSessionId])

  const handleRenameSession = useCallback((session: { id: string; title?: string }) => {
    setOpenDropdownId(null)
    setTimeout(() => {
      setRenamingSession({ id: session.id, title: session.title || "Untitled Chat" })
      setRenameInput(session.title || "Untitled Chat")
    }, 50)
  }, [])

  const handleConfirmRename = useCallback(async () => {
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
      const updated = await res.json()
      setChatSessions((prev) => prev.map((s) => (s.id === renamingSession.id ? { id: s.id, title: updated.title, updatedAt: updated.updatedAt } : s)))
    } catch {}
    setRenamingSession(null)
    setRenameInput("")
  }, [renamingSession, renameInput, draftId, effectiveUserId])

  if (!isLoaded) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    )
  }

  return (
    <div className={cn("flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card", isTauriEnv() && "pt-0")}>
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
      {!isTauriEnv() && (
        <EditorMenubar
          title={title}
          onTitleChange={setTitle}
          recentDrafts={recentDrafts}
          canUndo={canUndo}
          canRedo={canRedo}
          showSourceTab={pdfOptions.showSourceTab ?? false}
          showAgentTab={pdfOptions.showAgentTab ?? true}
          pageNumbers={pdfOptions.pageNumbers ?? true}
          header={pdfOptions.header ?? false}
          footer={pdfOptions.footer ?? true}
          syntaxHighlighting={pdfOptions.syntaxHighlighting ?? true}
          lineNumbers={pdfOptions.lineNumbers ?? true}
          compilePending={compile.isPending}
          onNewDraft={handleNewDraft}
          onNewFromTemplate={openTemplatePicker}
          onSaveAsTemplate={handleSaveAsTemplate}
          onOpenDraft={switchDraft}
          onDeleteDraft={deleteDraft}
          onSave={saveNow}
          onUndo={undo}
          onRedo={redo}
          onCompile={handleCompile}
          onDownload={handleCompileAndDownload}
          onExportDocx={handleExportDocx}
          onImportUnderleaf={handleOpenFileBrowser}
          onImportPdf={handleOpenPdfFileBrowser}
          onImportDocx={handleOpenDocxFileBrowser}
          onExportUnderleaf={handleExportUnderleaf}
          onOpenVersionHistory={handleOpenVersionHistory}
          onShowSourceTabChange={(show) => { Analytics.sourceViewToggled(show); setPdfOptions((p) => ({ ...p, showSourceTab: show })) }}
          onShowAgentTabChange={(show) => { Analytics.pdfOptionChanged("showAgentTab", show); setPdfOptions((p) => ({ ...p, showAgentTab: show })) }}
          onPageNumbersChange={(show) => { Analytics.pdfOptionChanged("pageNumbers", show); setPdfOptions((p) => ({ ...p, pageNumbers: show })) }}
          onHeaderChange={(show) => { Analytics.pdfOptionChanged("header", show); setPdfOptions((p) => ({ ...p, header: show })) }}
          onFooterChange={(show) => { Analytics.pdfOptionChanged("footer", show); setPdfOptions((p) => ({ ...p, footer: show })) }}
          onSyntaxHighlightingChange={(show) => { Analytics.pdfOptionChanged("syntaxHighlighting", show); setPdfOptions((p) => ({ ...p, syntaxHighlighting: show })) }}
          onLineNumbersChange={(show) => { Analytics.pdfOptionChanged("lineNumbers", show); setPdfOptions((p) => ({ ...p, lineNumbers: show })) }}
          enforceMandatory={pdfOptions.enforceMandatory ?? false}
          margin={pdfOptions.margin ?? "normal"}
          paperSize={pdfOptions.paperSize ?? "a4"}
          onEnforceMandatoryChange={(show) => { Analytics.pdfOptionChanged("enforceMandatory", show); setPdfOptions((p) => ({ ...p, enforceMandatory: show })) }}
          onMarginChange={(margin) => { Analytics.pdfOptionChanged("margin", margin); setPdfOptions((p) => ({ ...p, margin: margin as any })) }}
          onPaperSizeChange={(paperSize) => { Analytics.pdfOptionChanged("paperSize", paperSize); setPdfOptions((p) => ({ ...p, paperSize: paperSize as any })) }}
          pinchToResize={pdfOptions.pinchToResize ?? false}
          onPinchToResizeChange={(show) => { Analytics.pdfOptionChanged("pinchToResize", show); setPdfOptions((p) => ({ ...p, pinchToResize: show })) }}
          onAddBlock={addBlock}
          selectionMode={selectionMode}
          checkedCount={checkedBlocks.size}
          totalCount={blocks.length}
          onSelectAll={handleSelectAll}
          onDeselectAll={handleDeselectAll}
          onDeleteSelected={deleteCheckedBlocks}
          onStartSelection={handleStartSelection}
          showBlockDock={showBlockDock}
          onShowBlockDockChange={setShowBlockDock}
          leftPanelWidth={isDesktop ? leftPanelWidth : 320}
          rightPanelWidth={isDesktop ? rightPanelWidth : 0}
          permission={permission}
          onShare={() => setShareDialogOpen(true)}
          sharedByOwner={sharedByOwner}
        quickActions={[
          { id: "settings", icon: <SlidersIcon className="size-4" />, label: "Settings", onClick: () => setSettingsOpen((o) => !o) },
        ]}
        />
      )}
      {isTauriEnv() && (
        <MacosToolbar
          canUndo={canUndo}
          canRedo={canRedo}
          compilePending={compile.isPending}
          onUndo={undo}
          onRedo={redo}
          onCompile={handleCompile}
          onDownload={handleCompileAndDownload}
          onOpenVersionHistory={handleOpenVersionHistory}
          terminalActive={showTerminal}
          onToggleTerminal={() => setShowTerminal((v) => !v)}
          quickActions={[
            { id: "settings", icon: <SlidersIcon className="size-4" />, label: "Settings", onClick: () => setSettingsOpen((o) => !o) },
          ]}
        />
      )}
      <div className="flex flex-1 min-h-0 relative md:pt-2">
        <BlockPickerDock
          onAdd={addBlock}
          blocks={blocks}
          visible={showBlockDock}
          pinnedTypes={pinnedBlockTypes}
          canAddBlocks={canAddBlocks}
          canAddImages={canAddImages}
        />
        <div className={cn("flex-col mb-3", isDesktop ? "flex" : "hidden md:flex shrink-0 w-80")} style={isDesktop ? { width: leftPanelWidth, flexShrink: 0 } : undefined}>
          <div className={cn("flex flex-col flex-1 min-h-0 bg-muted dark:bg-card rounded-2xl overflow-hidden relative transition-opacity duration-200", isDraggingFile && "opacity-50")}>
            <AnimatePresence>
              {showBlocksOverlay && (
                <motion.div
                  key="blocks-updating-overlay"
                  className="absolute inset-0 z-20 bg-muted dark:bg-card rounded-2xl overflow-hidden pointer-events-none"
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
                  className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                />
                {blockSearch && (
                  <button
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
                  className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                />
                {chatSearch && (
                  <button
                    onClick={() => setChatSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <XIcon weight="regular" className="size-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Left Sidebar Tabs - below search */}
          <div className="px-3 pb-1">
            <Tabs value={leftSidebarTab} onValueChange={(v) => setLeftSidebarTab(v as "blocks" | "history")}>
              <TabsList variant="line" className="w-full grid grid-cols-2 h-7">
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
              <div className="flex-1 overflow-y-auto p-3 space-y-2 scroll-fade-b" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
                {blocks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4">
                    <BookIcon className="size-10 opacity-40" />
                    <p className="text-sm">No blocks yet</p>
                    <p className="text-xs max-w-48">Add a cover page, section, or any block to get started — or start from a template</p>
                    <div className="grid grid-cols-3 gap-2 mt-1">
                      {(["cover", "section", "code", "image", "toc", "table"] as const).map((type) => {
                        const Icon = icons[type]
                        return (
                          <Button key={type} variant="outline" size="xs" className="rounded-full" onClick={() => addBlock(type)}>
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
                      {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks)}
                    </SortableContext>
                    <DragOverlay>
                      {activeId ? (
                        <DragOverlayContent blockId={activeId} blocks={blocks} />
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
                  (chatSearch ? chatSessions.filter(s => (s.title || "").toLowerCase().includes(chatSearch.toLowerCase())) : chatSessions).map((s) => {
                    const isSelected = agentSessionId === s.id
                    return (
                      <div
                        key={s.id}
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
                    )
                  })
                )}
              </div>
            </>
          )}

          <div className="px-3 pt-6 pb-5 shrink-0">
            {leftSidebarTab === "blocks" ? (
              <BlockPickerPopover onAddBlock={addBlock} pinnedTypes={pinnedBlockTypes} onTogglePin={togglePinnedType} />
            ) : (
              <Button
                variant="default"
                className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9"
                onClick={() => {
                  skipAutoSelectRef.current = true
                  setAgentSessionId(null)
                  setCenterTab("agent")
                  loadChatSessions()
                }}
              >
                <PlusIcon weight="regular" className="size-4" />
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

        <div
          className="hidden xl:flex shrink-0 w-[6px] cursor-col-resize transition-colors duration-200 bg-transparent hover:bg-border/40 group items-center justify-center"
          onMouseDown={handleLeftResizeStart}
        >
          <div className="size-1 rounded-full bg-transparent group-hover:bg-border/60 transition-colors duration-200" />
        </div>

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
              versions.map((v) => (
                <button
                  key={v.id}
                  onClick={() => {
                    restoreVersion(v)
                    setRestoredVersionId(v.id)
                    Analytics.versionRestored(versions.length)
                    toast.success(`Restored version from ${new Date(v.timestamp).toLocaleString()}`)
                  }}
                  className={cn(
                    "w-full text-left p-3.5 rounded-2xl border-none bg-neutral-100/80 hover:bg-neutral-200/70 dark:bg-neutral-800/60 dark:hover:bg-neutral-800 transition-all cursor-pointer select-none active:scale-[0.98]",
                    restoredVersionId === v.id && "bg-zinc-200 dark:bg-neutral-700/90"
                  )}
                >
                  <p className="text-sm font-medium truncate">{v.title || "Untitled Document"}</p>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-muted-foreground">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <ClockIcon className="size-3.5 shrink-0" />
                      <span className="text-xs truncate">{new Date(v.timestamp).toLocaleString()}</span>
                    </div>
                    <span className="text-xs shrink-0 text-muted-foreground/80 font-normal">{v.blockCount} block{v.blockCount !== 1 ? "s" : ""}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="w-80">
          <SheetHeader>
            <SheetTitle>Settings</SheetTitle>
            <SheetDescription>Configure theme, page layout, and formatting options</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3 p-4 pt-0">
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider pt-1">Theme &amp; Display</p>
            <div className="flex items-center justify-between">
              <Label>Theme</Label>
              <div className="flex gap-1">
                {([
                  { value: "light", icon: SunIcon },
                  { value: "dark", icon: MoonIcon },
                  { value: "system", icon: MonitorIcon },
                ] as const).map(({ value, icon: Icon }) => (
                  <button
                    key={value}
                    onClick={() => setTheme(value)}
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded-[min(var(--radius-md),12px)] border transition-colors",
                      theme === value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background hover:bg-muted hover:text-foreground"
                    )}
                    title={value}
                  >
                    <Icon className="size-4" />
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="show-source">Typst Source Tab</Label>
              <button
                id="show-source"
                role="switch"
                aria-checked={pdfOptions.showSourceTab}
                onClick={() => { Analytics.sourceViewToggled(!pdfOptions.showSourceTab); setPdfOptions((p) => ({ ...p, showSourceTab: !p.showSourceTab })) }}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.showSourceTab ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.showSourceTab ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="show-agent">AI Agent Tab</Label>
              <button
                id="show-agent"
                role="switch"
                aria-checked={pdfOptions.showAgentTab}
                onClick={() => setPdfOptions((p) => ({ ...p, showAgentTab: !p.showAgentTab }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.showAgentTab ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.showAgentTab ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="syntax-hl">Syntax Highlighting</Label>
              <button
                id="syntax-hl"
                role="switch"
                aria-checked={pdfOptions.syntaxHighlighting}
                onClick={() => setPdfOptions((p) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.syntaxHighlighting ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.syntaxHighlighting ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="line-numbers">Code Line Numbers</Label>
              <button
                id="line-numbers"
                role="switch"
                aria-checked={pdfOptions.lineNumbers}
                onClick={() => setPdfOptions((p) => ({ ...p, lineNumbers: !p.lineNumbers }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.lineNumbers ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.lineNumbers ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Page Layout</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="page-numbers">Page Numbers</Label>
              <button
                id="page-numbers"
                role="switch"
                aria-checked={pdfOptions.pageNumbers}
                onClick={() => setPdfOptions((p) => ({ ...p, pageNumbers: !p.pageNumbers }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.pageNumbers ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.pageNumbers ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-header">Header</Label>
              <button
                id="pdf-header"
                role="switch"
                aria-checked={pdfOptions.header}
                onClick={() => setPdfOptions((p) => ({ ...p, header: !p.header }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.header ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.header ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-footer">Footer</Label>
              <button
                id="pdf-footer"
                role="switch"
                aria-checked={pdfOptions.footer}
                onClick={() => setPdfOptions((p) => ({ ...p, footer: !p.footer }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.footer ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.footer ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="page-margin">Page Margins</Label>
              <Select
                value={pdfOptions.margin || "normal"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, margin: v as any }))}
              >
                <SelectTrigger className="w-32 h-8 text-xs">
                  <SelectValue placeholder="Normal" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="compact">Compact (1.5cm)</SelectItem>
                    <SelectItem value="normal">Normal (2.5cm)</SelectItem>
                    <SelectItem value="wide">Wide (3.5cm)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="paper-size">Paper Size</Label>
              <Select
                value={pdfOptions.paperSize || "a4"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, paperSize: v as any }))}
              >
                <SelectTrigger className="w-32 h-8 text-xs">
                  <SelectValue placeholder="A4" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="a4">A4</SelectItem>
                    <SelectItem value="us-letter">US Letter</SelectItem>
                    <SelectItem value="legal">Legal</SelectItem>
                    <SelectItem value="a3">A3</SelectItem>
                    <SelectItem value="a5">A5</SelectItem>
                    <SelectItem value="b5">B5</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="page-start">Start Page</Label>
              <Input
                id="page-start"
                type="number"
                min={1}
                value={pdfOptions.pageNumberStart}
                onChange={(e) => {
                  const v = parseInt(e.target.value)
                  setPdfOptions((p) => ({ ...p, pageNumberStart: isNaN(v) || v < 1 ? 1 : v }))
                }}
                className="w-20 text-right"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="page-offset">Page Offset</Label>
              <Input
                id="page-offset"
                type="number"
                min={0}
                value={pdfOptions.pageNumberOffset}
                onChange={(e) => {
                  const v = parseInt(e.target.value)
                  setPdfOptions((p) => ({ ...p, pageNumberOffset: isNaN(v) || v < 0 ? 0 : v }))
                }}
                className="w-20 text-right"
              />
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Formatting</p>
            <div className="flex items-center justify-between">
              <Label>Accent Color</Label>
              <ColorPicker
                value={pdfOptions.accentColor || ""}
                onChange={(v) => { Analytics.pdfOptionChanged("accentColor", v || "none"); setPdfOptions((p) => ({ ...p, accentColor: v })) }}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="figure-labels">Figure Prefix</Label>
              <button
                id="figure-labels"
                role="switch"
                aria-checked={pdfOptions.figureLabels}
                onClick={() => setPdfOptions((p) => ({ ...p, figureLabels: !p.figureLabels }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.figureLabels ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.figureLabels ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            {pdfOptions.figureLabels && (
              <div className="flex items-center justify-between">
                <Label htmlFor="figure-prefix">Prefix</Label>
                <Input
                  id="figure-prefix"
                  value={pdfOptions.figureLabelPrefix}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
                  className="w-24 text-xs"
                />
              </div>
            )}
            <div className="flex items-center justify-between">
              <Label htmlFor="table-labels">Table Prefix</Label>
              <button
                id="table-labels"
                role="switch"
                aria-checked={pdfOptions.tableLabels}
                onClick={() => setPdfOptions((p) => ({ ...p, tableLabels: !p.tableLabels }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.tableLabels ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.tableLabels ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            {pdfOptions.tableLabels && (
              <div className="flex items-center justify-between">
                <Label htmlFor="table-prefix">Prefix</Label>
                <Input
                  id="table-prefix"
                  value={pdfOptions.tableLabelPrefix}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, tableLabelPrefix: e.target.value }))}
                  className="w-24 text-xs"
                />
              </div>
            )}
            <div className="flex items-center justify-between">
              <Label htmlFor="math-labels">Math Prefix</Label>
              <button
                id="math-labels"
                role="switch"
                aria-checked={pdfOptions.mathLabels}
                onClick={() => setPdfOptions((p) => ({ ...p, mathLabels: !p.mathLabels }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.mathLabels ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.mathLabels ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            {pdfOptions.mathLabels && (
              <div className="flex items-center justify-between">
                <Label htmlFor="math-prefix">Prefix</Label>
                <Input
                  id="math-prefix"
                  value={pdfOptions.mathLabelPrefix}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, mathLabelPrefix: e.target.value }))}
                  className="w-24 text-xs"
                />
              </div>
            )}
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Typography</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="font-family">Font Family</Label>
              <Input
                id="font-family"
                value={pdfOptions.fontFamily || ""}
                onChange={(e) => setPdfOptions((p) => ({ ...p, fontFamily: e.target.value }))}
                placeholder="Latin Modern Roman"
                className="w-36 text-xs"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="font-size">Font Size</Label>
              <div className="flex items-center gap-1">
                <Input
                  id="font-size"
                  type="number"
                  min={0}
                  max={72}
                  value={pdfOptions.fontSize || ""}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, fontSize: e.target.value ? parseInt(e.target.value) : 0 }))}
                  placeholder="Default"
                  className="w-16 text-xs text-right"
                />
                <span className="text-xs text-muted-foreground">pt</span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="line-spacing">Line Spacing</Label>
              <div className="flex items-center gap-1">
                <Input
                  id="line-spacing"
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={pdfOptions.lineSpacing || ""}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, lineSpacing: e.target.value ? parseFloat(e.target.value) : 0 }))}
                  placeholder="Default"
                  className="w-16 text-xs text-right"
                />
                <span className="text-xs text-muted-foreground">em</span>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="justify">Justify Text</Label>
              <button
                id="justify"
                role="switch"
                aria-checked={pdfOptions.justify}
                onClick={() => setPdfOptions((p) => ({ ...p, justify: !p.justify }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.justify ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.justify ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="heading-num">Heading Numbering</Label>
              <Select
                value={pdfOptions.headingNumbering || "1.1"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, headingNumbering: v as any }))}
              >
                <SelectTrigger className="w-24 h-8 text-xs">
                  <SelectValue placeholder="1.1" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="1">1, 2, 3</SelectItem>
                    <SelectItem value="1.1">1.1, 1.2</SelectItem>
                    <SelectItem value="1.1.1">1.1.1, 1.1.2</SelectItem>
                    <SelectItem value="I">I, II, III</SelectItem>
                    <SelectItem value="I.1">I.1, I.2</SelectItem>
                    <SelectItem value="a">a, b, c</SelectItem>
                    <SelectItem value="a.1">a.1, a.2</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Numbering</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="figure-num">Figure Numbering</Label>
              <Select
                value={pdfOptions.figureNumbering || "1.1"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, figureNumbering: v as any, figureLabels: p.figureLabels ?? true }))}
              >
                <SelectTrigger className="w-24 h-8 text-xs">
                  <SelectValue placeholder="1.1" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="1">1, 2, 3</SelectItem>
                    <SelectItem value="1.1">1.1, 1.2</SelectItem>
                    <SelectItem value="I">I, II, III</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="table-num">Table Numbering</Label>
              <Select
                value={pdfOptions.tableNumbering || "1.1"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, tableNumbering: v as any, tableLabels: p.tableLabels ?? true }))}
              >
                <SelectTrigger className="w-24 h-8 text-xs">
                  <SelectValue placeholder="1.1" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="1">1, 2, 3</SelectItem>
                    <SelectItem value="1.1">1.1, 1.2</SelectItem>
                    <SelectItem value="I">I, II, III</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="math-num">Math Numbering</Label>
              <Select
                value={pdfOptions.mathNumbering || "1.1"}
                onValueChange={(v) => setPdfOptions((p) => ({ ...p, mathNumbering: v as any, mathLabels: p.mathLabels ?? true }))}
              >
                <SelectTrigger className="w-24 h-8 text-xs">
                  <SelectValue placeholder="1.1" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="1">1, 2, 3</SelectItem>
                    <SelectItem value="1.1">1.1, 1.2</SelectItem>
                    <SelectItem value="I">I, II, III</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Metadata</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-title">PDF Title</Label>
              <Input
                id="pdf-title"
                value={pdfOptions.pdfTitle || ""}
                onChange={(e) => setPdfOptions((p) => ({ ...p, pdfTitle: e.target.value }))}
                placeholder="Use document title"
                className="w-36 text-xs"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-author">PDF Author</Label>
              <Input
                id="pdf-author"
                value={pdfOptions.pdfAuthor || ""}
                onChange={(e) => setPdfOptions((p) => ({ ...p, pdfAuthor: e.target.value }))}
                placeholder="Optional"
                className="w-36 text-xs"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-keywords">PDF Keywords</Label>
              <Input
                id="pdf-keywords"
                value={pdfOptions.pdfKeywords || ""}
                onChange={(e) => setPdfOptions((p) => ({ ...p, pdfKeywords: e.target.value }))}
                placeholder="keyword1, keyword2"
                className="w-36 text-xs"
              />
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Variables</p>
            <div className="flex flex-col gap-2">
              {coverBlock && (
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-muted-foreground/70 font-medium">From Cover Page</span>
                  {(["title", "author", "subject", "date", "college", "registrationNumber"] as const).map((field) => {
                    const coverData = coverBlock.data as Record<string, unknown>
                    return (
                      <div key={field} className="flex items-center justify-between text-xs">
                        <code className="text-muted-foreground">{`{{${field}}}`}</code>
                        <span className="text-muted-foreground/50 truncate ml-2 max-w-24 text-right">
                          {coverData[field] ? String(coverData[field]) : "—"}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-muted-foreground/70 font-medium">Built-in</span>
                <div className="flex items-center justify-between text-xs">
                  <code className="text-muted-foreground">{`{{currentDate}}`}</code>
                  <span className="text-muted-foreground/50">{new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <code className="text-muted-foreground">{`{{currentYear}}`}</code>
                  <span className="text-muted-foreground/50">{String(new Date().getFullYear())}</span>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground/70 font-medium">Custom</span>
                  <button
                    onClick={() => {
                      setVariables((prev) => [...prev, { key: "", value: "" }])
                    }}
                    className="text-[11px] text-primary hover:underline"
                  >
                    + Add
                  </button>
                </div>
                {variables.length === 0 ? (
                  <span className="text-[11px] text-muted-foreground/40 italic">No custom variables defined</span>
                ) : (
                  variables.map((v, i) => (
                    <div key={i} className="flex items-center gap-1">
                      <Input
                        value={v.key}
                        onChange={(e) => {
                          const next = [...variables]
                          next[i] = { ...next[i], key: e.target.value }
                          setVariables(next)
                        }}
                        placeholder="name"
                        className="h-6 w-20 text-[11px]"
                      />
                      <span className="text-muted-foreground/30">=</span>
                      <Input
                        value={v.value}
                        onChange={(e) => {
                          const next = [...variables]
                          next[i] = { ...next[i], value: e.target.value }
                          setVariables(next)
                        }}
                        placeholder="value"
                        className="h-6 flex-1 text-[11px]"
                      />
                      <button
                        onClick={() => {
                          setVariables((prev) => prev.filter((_, j) => j !== i))
                        }}
                        className="text-[11px] text-destructive/60 hover:text-destructive shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Advanced</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="pdf-bookmarks">PDF Bookmarks</Label>
              <button
                id="pdf-bookmarks"
                role="switch"
                aria-checked={pdfOptions.pdfBookmarks !== false}
                onClick={() => setPdfOptions((p) => ({ ...p, pdfBookmarks: p.pdfBookmarks === false ? true : false }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.pdfBookmarks !== false ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.pdfBookmarks !== false ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="enforce-mandatory">Enforce Mandatory Fields</Label>
              <button
                id="enforce-mandatory"
                role="switch"
                aria-checked={pdfOptions.enforceMandatory}
                onClick={() => setPdfOptions((p) => ({ ...p, enforceMandatory: !p.enforceMandatory }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.enforceMandatory ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.enforceMandatory ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <Separator />
            <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Privacy</p>
            <div className="flex items-center justify-between">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="settings-cloud-sync">Cloud Sync</Label>
                <span className="text-[11px] text-muted-foreground">Back up drafts to the cloud</span>
              </div>
              <button
                id="settings-cloud-sync"
                role="switch"
                aria-checked={draftSync}
                onClick={() => setDraftSync(!draftSync)}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  draftSync ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    draftSync ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={previewOpen} onOpenChange={(open) => { setPreviewOpen(open); if (open) { Analytics.previewOpened(); setHasUnviewedCompile(false); handleCompile() } else { Analytics.previewClosed() } }}>
        <SheetContent side="right" className="p-0 flex flex-col" showCloseButton={false}>
          <PdfPreview
            pdfUrl={pdfUrl}
            isCompiling={compile.isPending || agentStatus === "thinking"}
            isAiFixing={aiFixing}
            compileKey={compileKey}
            error={error}
            culprits={culprits}
            onCompile={handleCompile}
            onFixWithAi={handleFixWithAi}
            showSourceTab={pdfOptions.showSourceTab}
            sourceCode={currentSourceCode}
            title={title}
            diagnostics={compileDiagnostics}
            elapsedMs={compileElapsedMs}
            sheet
          />
        </SheetContent>
      </Sheet>

      <Tabs value={centerTab} onValueChange={(v) => { 
        setCenterTab(v as "editor" | "agent"); 
        if (v === "agent") setHasUnviewedAgentMessage(false);
        if (v === "editor") setHasUnviewedEditorSelection(false);
      }} className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        {pdfOptions.showAgentTab && (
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

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background md:rounded-2xl md:mb-3 md:pt-8">

        {/* Mobile toolbar */}
        <div className="flex md:hidden items-center justify-between px-3 py-2 border-none shrink-0 relative min-h-[44px]">
          <div className="flex items-center gap-1 z-20">
            <Sheet open={mobileBlocksOpen} onOpenChange={(open) => { setMobileBlocksOpen(open); if (open) setHasUnviewedBlocks(false) }}>
              <SheetTrigger render={<Button variant="secondary" size="icon-sm" className="relative rounded-full" data-cuelume-press />}>
                <ListIcon className="size-4" />
                {hasUnviewedBlocks && (
                  <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background animate-pulse" />
                )}
              </SheetTrigger>
              <SheetContent side="left" className="p-0 flex flex-col pl-[env(safe-area-inset-left)]" showCloseButton={false}>
                <div className="flex flex-col flex-1 min-h-0">
                  <div className="px-3 pt-3 pb-0.5">
                    {leftSidebarTab === "blocks" ? (
                      <div className="relative">
                        <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                        <Input
                          value={blockSearch}
                          onChange={(e) => setBlockSearch(e.target.value)}
                          placeholder="Search blocks..."
                          className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                        />
                        {blockSearch && (
                          <button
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
                          className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                        />
                        {chatSearch && (
                          <button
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
                      <div className="flex-1 overflow-y-auto p-3 space-y-2" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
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
                              {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks)}
                            </SortableContext>
                            <DragOverlay>
                              {activeId ? (
                                <DragOverlayContent blockId={activeId} blocks={blocks} />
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
                          (chatSearch ? chatSessions.filter(s => (s.title || "").toLowerCase().includes(chatSearch.toLowerCase())) : chatSessions).map((s) => {
                            const isSelected = agentSessionId === s.id
                            return (
                              <div
                                key={s.id}
                                onClick={() => {
                                  setAgentSessionId(s.id)
                                  setCenterTab("agent")
                                  setMobileBlocksOpen(false)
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
                            )
                          })
                        )}
                      </div>
                    </>
                  )}

                  <div className="px-3 pt-3 pb-4 shrink-0">
                    {leftSidebarTab === "blocks" ? (
                      <BlockPickerPopover onAddBlock={addBlock} pinnedTypes={pinnedBlockTypes} onTogglePin={togglePinnedType} />
                    ) : (
                      <Button
                        variant="default"
                         className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9"
                        onClick={() => {
                          skipAutoSelectRef.current = true
                          setAgentSessionId(null)
                          setCenterTab("agent")
                          loadChatSessions()
                          setMobileBlocksOpen(false)
                        }}
                      >
                        <PlusIcon weight="regular" className="size-4" />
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
              </SheetContent>
            </Sheet>
            <MobileAuthButton showUpgrade={showUpgrade} />
          </div>

          <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-10 max-w-[40%] text-center pointer-events-none">
            <span className="block truncate text-sm font-medium text-foreground">{title || "Untitled"}</span>
          </div>

          <div className="flex items-center gap-1.5 z-20 ml-auto">
          <Button variant="secondary" size="icon-sm" className="rounded-full" onClick={() => setSettingsOpen(true)} data-cuelume-press>
            <SlidersIcon className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" size="icon-sm" className="rounded-full" data-cuelume-press />}>
              <DotsThreeIcon weight="regular" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => { handleNewDraft() }}>
                <PlusIcon weight="regular" className="size-4" />
                New Document
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { saveNow() }}>
                <CheckIcon className="size-4" />
                Save
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { undo() }} disabled={!canUndo}>
                <ClockIcon className="size-4" />
                Undo
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { redo() }} disabled={!canRedo}>
                <ClockIcon className="size-4" />
                Redo
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { setSelectionMode(true); setCheckedBlocks(new Set()) }}>
                <CheckSquareIcon className="size-4" />
                Select Blocks
              </DropdownMenuItem>
              {selectionMode && (
                <DropdownMenuItem variant="destructive" onClick={deleteCheckedBlocks}>
                  <TrashIcon className="size-4" />
                  Delete Selected
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={openTemplatePicker}>
                <SquaresFourIcon className="size-4" weight="regular" />
                Templates
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleSaveAsTemplate}>
                <BookIcon className="size-4" weight="regular" />
                Save as Template
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <SunIcon className="size-4 dark:hidden" weight="regular" />
                  <MoonIcon className="size-4 hidden dark:block" weight="regular" />
                  <span>Theme</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-40">
                  <DropdownMenuItem onClick={() => setTheme("light")}>
                    <SunIcon className="size-4" weight="regular" />
                    <span>Light</span>
                    {theme === "light" && <CheckIcon className="size-4 ml-auto" weight="regular" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setTheme("dark")}>
                    <MoonIcon className="size-4" weight="regular" />
                    <span>Dark</span>
                    {theme === "dark" && <CheckIcon className="size-4 ml-auto" weight="regular" />}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setTheme("system")}>
                    <MonitorIcon className="size-4" weight="regular" />
                    <span>System</span>
                    {theme === "system" && <CheckIcon className="size-4 ml-auto" weight="regular" />}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

        {/* Mobile quick actions */}
        <div className="md:hidden flex items-center justify-between gap-1 px-3 py-1.5 border-none relative min-h-[40px]">
          <div className="shrink-0 flex items-center gap-1 z-20">
            <Button variant="secondary" size="sm" className="rounded-full size-8 p-0 shrink-0" onClick={handleOpenVersionHistory} data-cuelume-press title="Version history">
              <ClockCounterClockwiseIcon className="size-3.5" />
            </Button>
          </div>
          {pdfOptions.showAgentTab && (
            <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 z-10">
              <Tabs value={centerTab} onValueChange={(v) => { 
                setCenterTab(v as "editor" | "agent"); 
                if (v === "agent") setHasUnviewedAgentMessage(false);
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
            <Button variant="secondary" size="sm" onClick={() => { Analytics.previewOpened(); setPreviewOpen(true); setHasUnviewedCompile(false) }} className="relative rounded-full size-8 p-0 shrink-0" data-cuelume-press>
              <FileTextIcon className="size-3.5" />
              {hasUnviewedCompile && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background animate-pulse" />
              )}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={
                <Button variant="secondary" size="icon-sm" disabled={compile.isPending} data-cuelume-press className="rounded-full">
                  <DownloadSimpleIcon weight="regular" className="size-4" />
                </Button>
              } />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={handleCompileAndDownload} disabled={compile.isPending}>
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
        </div>


          <TabsContent value="editor" keepMounted className="flex-1 flex flex-col min-h-0 outline-none overflow-y-auto p-4 md:p-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom)+48px)] transition-opacity duration-200 data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-50">
            {selected ? (
              <div>
                <BlockEditor
                  block={selected}
                  onUpdate={updateBlock}
                  onNameChange={renameBlock}
                  enforceMandatory={pdfOptions.enforceMandatory}
                  syntaxHighlighting={pdfOptions.syntaxHighlighting}
                  onRunCodeBlock={isTauriEnv() ? handleRunCodeBlock : undefined}
                  onSaveBlockDefaults={saveBlockDefault}
                  onClearBlockDefaults={clearBlockDefault}
                  blockDefaultsExist={!!blockDefaults[selected.type as keyof BlockDefaultsMap]}
                />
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
                      <Button key={type} variant="secondary" size="xs" className="rounded-full" onClick={() => addBlock(type)}>
                        <Icon className="size-3.5" />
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
                <Button variant="secondary" size="xs" className="rounded-full gap-1.5" onClick={openTemplatePicker}>
                  <SquaresFourIcon className="size-3.5" />
                  Start from template
                </Button>
              </div>
            )}
          </TabsContent>
          {pdfOptions.showAgentTab && (
            <TabsContent value="agent" keepMounted className="flex-1 flex flex-col min-h-0 outline-none transition-opacity duration-200 data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-50">
              <AgentChat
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

        <div
          className="hidden xl:flex shrink-0 w-[6px] cursor-col-resize transition-colors duration-200 bg-transparent hover:bg-border/40 group items-center justify-center"
          onMouseDown={handleRightResizeStart}
        >
          <div className="size-1 rounded-full bg-transparent group-hover:bg-border/60 transition-colors duration-200" />
        </div>

        <div className={cn("flex-col mb-3", isDesktop ? "flex" : "hidden xl:flex shrink-0 w-[480px]")} style={isDesktop ? { width: rightPanelWidth, flexShrink: 0 } : undefined}>
          <div className="flex flex-col flex-1 min-h-0 bg-muted dark:bg-card rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-border/30 shrink-0">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setRightPanelTab("preview")}
                className={`text-xs px-2.5 py-1 rounded-md transition-colors ${rightPanelTab === "preview" ? "bg-accent text-accent-foreground font-medium" : "text-muted-foreground hover:text-foreground"}`}
              >
                Preview
              </button>
              <button
                onClick={() => setRightPanelTab("comments")}
                className={`text-xs px-2.5 py-1 rounded-md transition-colors flex items-center gap-1 ${rightPanelTab === "comments" ? "bg-accent text-accent-foreground font-medium" : "text-muted-foreground hover:text-foreground"}`}
              >
                Comments
                {Object.keys(commentCounts).length > 0 && (
                  <span className="size-1.5 rounded-full bg-primary" />
                )}
              </button>
            </div>
          </div>
          {rightPanelTab === "preview" ? (
          <PdfPreview
            pdfUrl={pdfUrl}
            isCompiling={compile.isPending || agentStatus === "thinking"}
            isAiFixing={aiFixing}
            compileKey={compileKey}
            error={error}
            culprits={culprits}
            onCompile={handleCompile}
            onFixWithAi={handleFixWithAi}
            showSourceTab={pdfOptions.showSourceTab}
            sourceCode={currentSourceCode}
            title={title}
            diagnostics={compileDiagnostics}
            elapsedMs={compileElapsedMs}
            pinchToResize={pdfOptions.pinchToResize ?? false}
          />
          ) : (
            <CommentsPanel
              open={rightPanelTab === "comments"}
              draftId={draftId}
              blocks={blocks}
              selectedBlockId={selectedId}
              permission={permission}
            />
          )}
        </div>
      </div>

      </div>

      {isTauriEnv() && (
        <TerminalPanel ref={terminalRef} visible={showTerminal} onClose={() => setShowTerminal(false)} />
      )}

      <Dialog open={showUpgradeDialog !== null} onOpenChange={(open: boolean) => { if (!open) setShowUpgradeDialog(null); else if (showUpgradeDialog) Analytics.upgradeDialogViewed(showUpgradeDialog) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start your 7-day free trial</DialogTitle>
            <DialogDescription>
              {showUpgradeDialog === "blocks"
                ? "You've reached the block limit for your current plan. Upgrade to Premium for unlimited blocks."
                : showUpgradeDialog === "drafts"
                  ? "You've reached the document limit for your current plan. Upgrade to Premium for unlimited documents."
                  : showUpgradeDialog === "export"
                    ? "Export to Word is a Premium feature. Upgrade to unlock it."
                    : showUpgradeDialog === "images"
                      ? userPlan === "free"
                        ? "You've reached the 30-image limit for your current plan. Upgrade to Premium for unlimited images."
                        : "You've reached the 10-image limit. Sign in for higher limits or upgrade to Premium for unlimited images."
                      : showUpgradeDialog === "templates"
                        ? "Save as Template is a Premium feature. Upgrade to save custom templates."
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
                  window.location.href = "/api/auth/google"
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
              <SparkleIcon className="size-4" />
              Start 7-day free trial
            </Button>
          </div>
          {!user && (
            <p className="text-xs text-muted-foreground text-center">
              <a href="/api/auth/google" onClick={() => Analytics.signInClicked("upgrade_dialog")} className="underline underline-offset-3 hover:text-foreground transition-colors">
                Sign in first
              </a>
              {" "}to upgrade your plan.
            </p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showDownloadLimitDialog} onOpenChange={setShowDownloadLimitDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sign in to keep downloading</DialogTitle>
            <DialogDescription>
              You've hit the anonymous download limit. Sign in for free to download unlimited documents and unlock more features.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button variant="default" size="lg" className="justify-center gap-2" onClick={() => { Analytics.signInClicked("download_limit"); window.location.href = "/api/auth/google" }}>
              <SignInIcon className="size-4" />
              Sign in with Google
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center">
            Your documents are saved locally — sign in any time to keep them.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog open={showDraftLimitDialog} onOpenChange={setShowDraftLimitDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Document limit reached</DialogTitle>
            <DialogDescription>
              You've reached the maximum number of saved documents for anonymous users. Sign in for free to save more documents.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button variant="default" size="lg" className="justify-center gap-2" onClick={() => { Analytics.signInClicked("draft_limit"); window.location.href = "/api/auth/google" }}>
              <SignInIcon className="size-4" />
              Sign in with Google
            </Button>
          </div>
          <p className="text-xs text-muted-foreground text-center">
            Your documents are saved locally — sign in any time to keep them.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog open={proposedFixes !== null && proposedFixes.length > 0} onOpenChange={(open: boolean) => { if (!open) setProposedFixes(null) }}>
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

      <Dialog open={globalFixError !== null} onOpenChange={(open: boolean) => { if (!open) setGlobalFixError(null) }}>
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
            <Button variant="outline" size="sm" onClick={() => setGlobalFixError(null)}>
              <XIcon weight="regular" className="size-3.5" />
              Dismiss
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {aiFixing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <SparkleIcon className="size-8 animate-pulse text-amber-500" />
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
        blocks={blocks}
        pdfOptions={pdfOptions}
        documentTitle={title}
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

      <ShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        draftId={draftId}
      />

    </div>
  )
}
