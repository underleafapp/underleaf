import { useNavigate, useLocation, Link } from "@tanstack/react-router"
import {
  MagnifyingGlassIcon,
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignInIcon,
  QuestionIcon,
  FileTextIcon,
  HouseSimpleIcon,
  ShieldIcon,
  GearSixIcon,
  PlusIcon,
  SidebarSimpleIcon,
  XIcon,
  SquaresFourIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { createCheckoutSession } from "@/lib/payments"
import { Analytics } from "@/lib/analytics"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SignInDialog } from "@/components/sign-in-dialog"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { useBreakpoint } from "@/lib/use-media-query"
import { genDraftId, cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import { useChatSessions } from "@/hooks/use-chat-sessions"
import {
  useFolders,
  useMoveDraftsToFolder,
} from "@/hooks/use-folders"
import {
  deleteDrafts,
  renameDraft,
  duplicateDraft,
  updateDraftMetadata,
  type DraftMeta,
} from "@/editor/document/repository"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import { logger } from "@/lib/client-logger"
import { isDesktop, isMacOS } from "@/lib/desktop-env"
import {
  getPinnedDraftIds,
  toggleDraftPinned,
  getTrashedDrafts,
  moveToTrash as moveToTrashStorage,
  restoreFromTrash as restoreFromTrashStorage,
  removeFromTrash as removeFromTrashStorage,
  emptyTrash as emptyTrashStorage,
  getExpandedFolderIds,
  toggleFolderExpanded,
  setFolderExpanded,
  type TrashedDraftMeta,
} from "@/lib/sidebar-storage"
import { buildFolderTree, type FolderTreeItem as FolderTreeItemType } from "@/types/folder"
import { SidebarResizer } from "./sidebar/sidebar-resizer"
import { SidebarSection } from "./sidebar/sidebar-section"
import { SidebarDocItem } from "./sidebar/sidebar-doc-item"
import { SidebarTrash } from "./sidebar/sidebar-trash"
import { FolderTreeItem } from "./folder/folder-tree-item"
import { FolderCrudDialogs, useFolderCrud } from "./folder/folder-crud-dialogs"
import type { SessionListItem } from "@/types/session"
import type { ReactNode } from "react"
import { lazy, Suspense, useMemo, useState, useRef, useCallback, useEffect } from "react"

// The picker and its template data are only needed after an explicit user
// action. Keeping this import lazy prevents template UI from contributing to
// every editor's startup path while retaining the complete picker behavior.
const TemplatePicker = lazy(() => import("./template-picker").then((module) => ({ default: module.TemplatePicker })))

export interface AppSidebarProps {
  children?: ReactNode
  onClose?: () => void
  activeDraftId?: string | null
  activeChatId?: string | null
  onToggleCollapse?: () => void
  className?: string
  width?: number
  onWidthChange?: (width: number) => void
}

const NAV_ITEMS = [
  { to: "/home" as const, label: "All Documents", icon: HouseSimpleIcon },
]

export function AppSidebar({
  children,
  onClose,
  activeDraftId,
  activeChatId = null,
  onToggleCollapse,
  className,
  width: _width,
  onWidthChange,
}: AppSidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const isMobile = useBreakpoint("mobile")
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [searchQuery, setSearchQuery] = useState("")
  const [searchExpanded, setSearchExpanded] = useState(false)
  const [signInOpen, setSignInOpen] = useState(false)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [upgrading, setUpgrading] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)

  // Native desktop documents do not have a server metadata endpoint. Keep the
  // old local metadata store as a narrowly scoped fallback for that surface;
  // web state below comes exclusively from the draft metadata query.
  const desktop = isDesktop()
  const [desktopPinnedIds, setDesktopPinnedIds] = useState<string[]>(() => desktop ? getPinnedDraftIds() : [])
  const [desktopTrashedList, setDesktopTrashedList] = useState<TrashedDraftMeta[]>(() => desktop ? getTrashedDrafts() : [])
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set(getExpandedFolderIds())
  )

  // Refresh desktop-only metadata and expanded folders on focus.
  useEffect(() => {
    const handleFocus = () => {
      if (desktop) {
        setDesktopPinnedIds(getPinnedDraftIds())
        setDesktopTrashedList(getTrashedDrafts())
      }
      setExpandedFolderIds(new Set(getExpandedFolderIds()))
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [desktop])

  const { data: draftMetas = [] } = useDraftMetas()
  const { data: chatSessions = [] } = useChatSessions()
  const { data: trashedDraftMetas = [] } = useDraftMetas({ trashedOnly: true, enabled: !desktop })
  const { data: folders = [] } = useFolders()
  const moveDraftsMutation = useMoveDraftsToFolder()

  const folderCrud = useFolderCrud({
    onCreated: (created, parentId) => {
      setFolderExpanded(created.id, true)
      if (parentId) setFolderExpanded(parentId, true)
      setExpandedFolderIds((prev) => new Set([...prev, created.id, ...(parentId ? [parentId] : [])]))
    },
  })

  const trashedList = useMemo<TrashedDraftMeta[]>(() => {
    if (desktop) return desktopTrashedList
    return trashedDraftMetas
      .filter((draft) => draft.trashed === true || draft.isTrashed === true)
      .map((draft) => ({
        id: draft.id,
        title: draft.title || "Untitled",
        updatedAt: draft.updatedAt,
        nodeCount: draft.nodeCount,
        deletedAt: draft.deletedAt ?? draft.trashedAt ?? draft.updatedAt,
      }))
  }, [desktop, desktopTrashedList, trashedDraftMetas])

  // The ordinary web list excludes trashed rows server-side. Keep this guard
  // so the sidebar remains correct while an optimistic metadata update is in
  // flight and for older desktop listing responses.
  const trashedIdSet = useMemo(() => new Set(trashedList.map((t) => t.id)), [trashedList])
  const activeDrafts = useMemo(
    () => draftMetas.filter((d) => !trashedIdSet.has(d.id) && d.trashed !== true && d.isTrashed !== true),
    [draftMetas, trashedIdSet]
  )
  const chatSessionsByDraftId = useMemo(() => {
    const map = new Map<string, SessionListItem[]>()
    for (const session of chatSessions) {
      if (!session.draftId) continue
      const sessions = map.get(session.draftId) ?? []
      sessions.push(session)
      map.set(session.draftId, sessions)
    }
    return map
  }, [chatSessions])
  const pinnedIdSet = useMemo(() => desktop
    ? new Set(desktopPinnedIds)
    : new Set(activeDrafts.filter((draft) => draft.starred === true || draft.isPinned === true).map((draft) => draft.id)),
    [activeDrafts, desktop, desktopPinnedIds])
  const pinnedIds = useMemo(() => [...pinnedIdSet], [pinnedIdSet])

  // Group drafts by folder
  const draftsByFolderId = useMemo(() => {
    const map = new Map<string, DraftMeta[]>()
    for (const d of activeDrafts) {
      if (d.folderId) {
        const list = map.get(d.folderId) ?? []
        list.push(d)
        map.set(d.folderId, list)
      }
    }
    return map
  }, [activeDrafts])

  // Build folder hierarchy
  const folderTree = useMemo(() => buildFolderTree(folders), [folders])

  // Separate pinned vs unfiled recent drafts
  const pinnedDrafts = useMemo(
    () => activeDrafts.filter((d) => pinnedIdSet.has(d.id)),
    [activeDrafts, pinnedIdSet]
  )

  // Unfiled drafts are drafts at root level (without a folderId)
  const unfiledDrafts = useMemo(
    () => activeDrafts.filter((d) => !d.folderId),
    [activeDrafts]
  )

  const recentDrafts = useMemo(
    () => (pinnedDrafts.length > 0 ? unfiledDrafts.filter((d) => !pinnedIdSet.has(d.id)) : unfiledDrafts),
    [unfiledDrafts, pinnedDrafts.length, pinnedIdSet]
  )

  // Rename modal state
  const [renameTarget, setRenameTarget] = useState<DraftMeta | null>(null)
  const [renameTitle, setRenameTitle] = useState("")
  const [renaming, setRenaming] = useState(false)

  // The editor route owns typed draft selection and passes it down explicitly.
  // Home/sidebar instances without an editor simply have no selected draft.
  const currentDraftId = activeDraftId ?? null
  const [expandedDocumentIds, setExpandedDocumentIds] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (currentDraftId) {
      setExpandedDocumentIds((previous) => previous.has(currentDraftId) ? previous : new Set(previous).add(currentDraftId))
    }
  }, [currentDraftId])

  // Auto-expand folder containing active draft
  useEffect(() => {
    if (!currentDraftId) return
    const activeDoc = activeDrafts.find((d) => d.id === currentDraftId)
    if (activeDoc?.folderId) {
      setFolderExpanded(activeDoc.folderId, true)
      setExpandedFolderIds((prev) => new Set([...prev, activeDoc.folderId!]))
    }
  }, [currentDraftId, activeDrafts])

  const isActive = (to: string) => {
    if (to === "/help") return location.pathname.startsWith("/help")
    return location.pathname === to
  }

  const metadataMutation = useMutation({
    mutationFn: async (patch: { ids: string[]; starred?: boolean; trashed?: boolean }) => {
      await updateDraftMetadata(patch)
    },
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ["draft-metas"] })
      const previous = queryClient.getQueriesData<DraftMeta[]>({ queryKey: ["draft-metas"] })
      for (const [key, current] of previous) {
        if (!current) continue
        const trashedOnly = (key[1] as { trashedOnly?: boolean } | undefined)?.trashedOnly === true
        queryClient.setQueryData<DraftMeta[]>(key, current
          .map((draft) => {
            if (!patch.ids.includes(draft.id)) return draft
            return {
              ...draft,
              ...(patch.starred === undefined ? {} : { starred: patch.starred, isPinned: patch.starred }),
              ...(patch.trashed === undefined ? {} : {
                trashed: patch.trashed,
                isTrashed: patch.trashed,
                deletedAt: patch.trashed ? (draft.deletedAt ?? draft.trashedAt ?? Date.now()) : undefined,
                trashedAt: patch.trashed ? (draft.trashedAt ?? draft.deletedAt ?? Date.now()) : null,
              }),
            }
          })
          .filter((draft) => trashedOnly
            ? draft.trashed === true || draft.isTrashed === true
            : draft.trashed !== true && draft.isTrashed !== true))
      }
      return { previous }
    },
    onError: (error, _patch, context) => {
      context?.previous.forEach(([key, value]) => queryClient.setQueryData(key, value))
      toast.error(error instanceof Error ? error.message : "Failed to update document")
    },
  })

  const q = searchQuery.toLowerCase().trim()
  const hasQuery = q.length > 0

  const draftSearchIndex = useMemo(() => createFuzzyIndex(activeDrafts, ["title"]), [activeDrafts])
  const guideSearchIndex = useMemo(() => createFuzzyIndex(guides, ["title", "description"]), [])

  const matchingDrafts = hasQuery
    ? filterWithFallback(activeDrafts, draftSearchIndex, searchQuery, (d) => [d.title])
    : []

  const matchingGuides = hasQuery
    ? filterWithFallback(guides, guideSearchIndex, searchQuery, (g) => [g.title, g.description])
    : []

  const showGlobalResults = hasQuery && (matchingDrafts.length > 0 || matchingGuides.length > 0)

  const handleCreateNewDraft = (folderId?: string) => {
    const newId = genDraftId()
    setSearchQuery("")
    onClose?.()
    navigate({
      to: "/new",
      search: folderId ? { draft: newId, folder: folderId, isNew: true } : { draft: newId, isNew: true },
    })
  }

  const handleOpenDraft = (id: string) => {
    setSearchQuery("")
    onClose?.()
    navigate({ to: "/new", search: { draft: id } })
  }

  const handleToggleDocumentExpanded = (id: string) => {
    setExpandedDocumentIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleOpenChat = (draftId: string, sessionId: string) => {
    setSearchQuery("")
    onClose?.()
    navigate({ to: "/new", search: { draft: draftId, session: sessionId } })
  }

  const handleNewChat = (draftId: string) => {
    setSearchQuery("")
    onClose?.()
    navigate({ to: "/new", search: { draft: draftId, session: undefined } })
  }

  const handleTogglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (desktop) {
      toggleDraftPinned(id)
      setDesktopPinnedIds(getPinnedDraftIds())
      return
    }
    const draft = draftMetas.find((item) => item.id === id)
    const starred = !(draft?.starred === true || draft?.isPinned === true)
    metadataMutation.mutate({ ids: [id], starred })
  }

  const handleToggleFolderExpanded = (folderId: string) => {
    const isNowExpanded = toggleFolderExpanded(folderId)
    setExpandedFolderIds((prev) => {
      const next = new Set(prev)
      if (isNowExpanded) {
        next.add(folderId)
      } else {
        next.delete(folderId)
      }
      return next
    })
  }

  const handleDropDraftToFolder = (draftId: string, targetFolderId: string) => {
    void moveDraftsMutation.mutateAsync({
      draftIds: [draftId],
      folderId: targetFolderId,
    })
  }

  const handleRenameSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!renameTarget || !renameTitle.trim()) return
    setRenaming(true)
    try {
      await renameDraft(renameTarget.id, renameTitle.trim())
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) =>
        prev?.map((d) => (d.id === renameTarget.id ? { ...d, title: renameTitle.trim() } : d)) ?? prev
      )
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document renamed")
      setRenameTarget(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to rename document")
    } finally {
      setRenaming(false)
    }
  }

  const handleDuplicate = async (d: DraftMeta) => {
    try {
      const newId = await duplicateDraft(d.id)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document duplicated")
      navigate({ to: "/new", search: { draft: newId } })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to duplicate document")
    }
  }

  const handleMoveToTrash = (d: DraftMeta) => {
    if (desktop) {
      moveToTrashStorage(d)
      setDesktopPinnedIds(getPinnedDraftIds())
      setDesktopTrashedList(getTrashedDrafts())
      toast.success("Document moved to trash")
    } else {
      metadataMutation.mutate({ ids: [d.id], starred: false, trashed: true })
      toast.success("Document moved to trash")
    }
    if (currentDraftId === d.id) {
      navigate({ to: "/home" })
    }
  }

  const handleRestoreFromTrash = (id: string) => {
    if (desktop) {
      const restored = restoreFromTrashStorage(id)
      setDesktopTrashedList(getTrashedDrafts())
      if (restored) toast.success("Document restored")
      return
    }
    metadataMutation.mutate({ ids: [id], trashed: false })
    toast.success("Document restored")
  }

  const handlePermanentDelete = async (id: string) => {
    try {
      if (desktop) {
        removeFromTrashStorage(id)
        setDesktopTrashedList(getTrashedDrafts())
      }
      await deleteDrafts([id])
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) =>
        prev?.filter((item) => item.id !== id) ?? prev
      )
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document deleted permanently")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete document")
    }
  }

  const handleEmptyTrash = async () => {
    const ids = desktop ? emptyTrashStorage() : trashedList.map((draft) => draft.id)
    if (desktop) setDesktopTrashedList([])
    if (ids.length === 0) return
    try {
      await deleteDrafts(ids)
      queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) =>
        prev?.filter((item) => !ids.includes(item.id)) ?? prev
      )
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Trash emptied")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to empty trash")
    }
  }

  // File import handling (via button or drop)
  const handleImportFile = async (file: File) => {
    const loadingToast = toast.loading(`Importing "${file.name}"...`)
    try {
      const newId = genDraftId()
      let savedDraftId = newId
      const title = file.name.replace(/\.[^.]+$/, "")

      const { saveDocumentV2, saveLocalDocumentV2 } = await import("@/editor/document/storage")
      const { deleteDrafts } = await import("@/editor/document/repository")
      const now = new Date().toISOString()

      if (file.name.endsWith(".underleaf")) {
        const text = await file.text()
        const parsed = JSON.parse(text) as unknown
        const { UNDERLEAF_DOCUMENT_SCHEMA } = await import("@/editor/document/schema")
        const validation = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parsed)
        if (!validation.success) throw new Error("unsupported legacy format")
        const json = validation.data
        const doc = { ...json, id: newId, createdAt: json.createdAt || now, updatedAt: now }
        const saved = desktop ? await saveLocalDocumentV2(doc as any) : await saveDocumentV2(doc as any)
        savedDraftId = saved.filePath ?? newId
      } else if (file.name.endsWith(".docx") || file.name.endsWith(".pdf")) {
        const { importDocument } = await import("@/lib/document-import")
        const { importModelToPlateValue, materializeImportedPlateImages } = await import("@/lib/import-model-to-plate")
        const { releaseImportPreviews } = await import("@/lib/import-model")
        const result = await importDocument(file, { localOcr: false })
        try {
          const plateNodes = importModelToPlateValue(result.items, { insertPageBreaks: file.name.endsWith(".pdf") })
          const content = plateNodes.length > 0 ? plateNodes : [{ id: crypto.randomUUID(), type: "p", children: [{ text: `Imported ${file.name}` }] }]
          const doc = {
            version: 2 as const,
            schemaRevision: 2 as const,
            id: newId,
            title,
            content: content as any,
            variables: [],
            publishing: {},
            createdAt: now,
            updatedAt: now,
          }
          if (desktop) {
            const saved = await saveLocalDocumentV2(doc as any)
            savedDraftId = saved.filePath ?? newId
            await materializeImportedPlateImages(plateNodes, newId)
            await saveLocalDocumentV2({ ...doc, content: plateNodes as any, updatedAt: new Date().toISOString() } as any)
          } else {
            const saved = await saveDocumentV2(doc as any)
            savedDraftId = saved.filePath ?? newId
            try {
              await materializeImportedPlateImages(plateNodes, newId)
              await saveDocumentV2({ ...doc, content: plateNodes as any, updatedAt: new Date().toISOString() } as any, { clientVersion: saved.version })
            } catch (matErr) {
              await deleteDrafts([newId]).catch(() => {})
              throw matErr
            }
          }
        } finally {
          releaseImportPreviews(result.items)
        }
      } else if (file.name.endsWith(".md") || file.name.endsWith(".markdown")) {
        const { importMarkdownToPlateValue, materializeMarkdownImages } = await import("@/editor/export/markdown")
        const text = await file.text()
        const content = await importMarkdownToPlateValue(text, newId, undefined, { materialize: false })
        const draft = {
          version: 2 as const,
          schemaRevision: 2 as const,
          id: newId,
          title,
          content: content as any,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        }
        if (desktop) {
          const saved = await saveLocalDocumentV2(draft as any)
          savedDraftId = saved.filePath ?? newId
          await materializeMarkdownImages(content, newId)
          await saveLocalDocumentV2({ ...draft, content: content as any, updatedAt: new Date().toISOString() } as any)
        } else {
          const saved = await saveDocumentV2(draft as any)
          savedDraftId = saved.filePath ?? newId
          try {
            await materializeMarkdownImages(content, newId)
            await saveDocumentV2({ ...draft, content: content as any, updatedAt: new Date().toISOString() } as any, { clientVersion: saved.version })
          } catch (matErr) {
            await deleteDrafts([newId]).catch(() => {})
            throw matErr
          }
        }
      } else if (file.name.endsWith(".html") || file.name.endsWith(".htm")) {
        const { htmlToPlateValue } = await import("@/editor/export/html")
        const text = await file.text()
        const content = htmlToPlateValue(text)
        const doc = {
          version: 2 as const,
          schemaRevision: 2 as const,
          id: newId,
          title,
          content: content as any,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        }
        const saved = desktop ? await saveLocalDocumentV2(doc as any) : await saveDocumentV2(doc as any)
        savedDraftId = saved.filePath ?? newId
      } else {
        const text = await file.text()
        const doc = {
          version: 2 as const,
          schemaRevision: 2 as const,
          id: newId,
          title,
          content: [{ id: crypto.randomUUID(), type: "p", children: [{ text }] }],
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        }
        const saved = desktop ? await saveLocalDocumentV2(doc as any) : await saveDocumentV2(doc as any)
        savedDraftId = saved.filePath ?? newId
      }

      toast.dismiss(loadingToast)
      toast.success(`Imported "${file.name}"`)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      onClose?.()
      navigate({ to: "/new", search: { draft: savedDraftId } })
    } catch (err) {
      toast.dismiss(loadingToast)
      toast.error(err instanceof Error ? err.message : "Failed to import file")
    }
  }

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragOver(false)
      const file = e.dataTransfer.files?.[0]
      if (file) {
        void handleImportFile(file)
      }
    },
    []
  )

  const handleUpgrade = async () => {
    setUpgrading(true)
    try {
      Analytics.upgradeClicked()
      const url = await createCheckoutSession("monthly")
      window.location.href = url
    } catch (err) {
      logger.warn(`[app-sidebar] upgrade checkout failed: ${err instanceof Error ? err.message : String(err)}`)
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setUpgrading(false)
    }
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "relative flex flex-col h-full overflow-hidden select-none",
        isDragOver && "ring-2 ring-primary ring-inset bg-primary/5",
        className
      )}
    >
      {/* Brand Header */}
      <div data-drag-region={isMacOS() ? true : undefined} className="flex items-center justify-between pl-4 pr-3 h-13 shrink-0 mac:pl-[76px]">
        <Link
          to="/home"
          onClick={() => { setSearchQuery(""); onClose?.() }}
          className="flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors group cursor-pointer"
        >
          <img src="/underleaf-icon.png" alt="Underleaf" className="size-5.5 transition-transform group-hover:scale-105" />
          {searchExpanded ? (
            <Input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search..."
              aria-label="Search documents and guides"
              className="h-7 w-36 border-none bg-input/40 px-2 text-xs shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchQuery("")
                  setSearchExpanded(false)
                }
              }}
            />
          ) : (
            <span className="text-sm font-semibold tracking-tight text-foreground">Underleaf</span>
          )}
        </Link>

        <div className="flex items-center gap-1 shrink-0">
          {searchExpanded && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("")
                setSearchExpanded(false)
              }}
              title="Close search"
              aria-label="Close search"
              className="size-7 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors cursor-pointer"
            >
              <XIcon className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSearchExpanded(true)}
            title="Search"
            aria-label="Search"
            className={cn("size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 hover:text-foreground transition-colors cursor-pointer", searchExpanded ? "hidden" : "flex")}
          >
            <MagnifyingGlassIcon className="size-4" />
          </button>

          {onToggleCollapse && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onToggleCollapse}
              title="Collapse sidebar (⌘\)"
              aria-label="Collapse sidebar"
              className="size-7 rounded-lg text-muted-foreground hover:text-foreground hidden md:flex cursor-pointer"
            >
              <SidebarSimpleIcon className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Quick Action: New Document + Search */}
      <div className="px-3 pt-1 pb-0 shrink-0 space-y-2">
        <Button
          onClick={() => handleCreateNewDraft()}
          variant="ghost"
          className="w-full h-8.5 items-center justify-start gap-2.5 rounded-lg px-2.5 text-left text-xs font-medium text-foreground/80 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer mac-sb-row"
          size="sm"
        >
          <PlusIcon className="size-3.5 shrink-0 mac-sb-icon text-muted-foreground" weight="bold" />
          <span>New document</span>
        </Button>

      </div>

      {/* Main Navigation Links */}
      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-0">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <button
            type="button"
            key={to}
            onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to }) }}
            className={cn(
              "flex w-full h-8.5 items-center gap-2.5 px-2.5 rounded-lg transition-colors cursor-pointer text-left text-xs font-medium text-foreground/80 mac-sb-row",
              isActive(to) ? "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground mac-sb-row-active" : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
            )}
          >
            <Icon className="size-3.5 shrink-0 mac-sb-icon text-muted-foreground" />
            <span>{label}</span>
          </button>
        ))}

        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.typ,.md,.tex,.pdf,.txt"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) {
              void handleImportFile(file)
            }
            e.target.value = ""
          }}
        />
      </div>

      <div className="border-t border-border/40 mx-3 my-1" />

      {/* Scrollable Center Section: Search Results OR Favorites, Folders, Recents, Trash & Children */}
      <div className="flex-1 overflow-y-auto space-y-2 pl-3 pr-0 pt-1">
        {showGlobalResults ? (
          <div className="py-1 space-y-3">
            {matchingDrafts.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 px-1">Documents</p>
                <div className="space-y-0.5">
                  {matchingDrafts.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => handleOpenDraft(d.id)}
                      className={cn(
                        "flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors group cursor-pointer mac-sb-row",
                        currentDraftId === d.id
                          ? "bg-neutral-200/70 dark:bg-neutral-800/80 font-medium text-foreground mac-sb-row-active"
                          : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-foreground/80"
                      )}
                    >
                      <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                      <span className="truncate flex-1">{d.title || "Untitled"}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {matchingGuides.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 px-1">Guides</p>
                <div className="space-y-0.5">
                  {matchingGuides.map((g) => (
                    <button
                      type="button"
                      key={g.slug}
                      onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to: "/help/$topic", params: { topic: g.slug } }) }}
                      className="flex w-full items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors cursor-pointer mac-sb-row text-foreground/80"
                    >
                      <QuestionIcon className="size-3.5 shrink-0 text-muted-foreground mac-sb-icon" />
                      <span className="truncate flex-1">{g.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {pinnedDrafts.length > 0 && (
              <SidebarSection
                id="favorites"
                title="Starred"
                defaultOpen={true}
              >
                {pinnedDrafts.map((d) => (
                  <SidebarDocItem
                    key={d.id}
                    doc={d}
                    isSelected={currentDraftId === d.id}
                    isPinned={true}
                    onSelect={() => handleOpenDraft(d.id)}
                    onTogglePin={(e) => handleTogglePin(d.id, e)}
                    onRename={() => {
                      setRenameTarget(d)
                      setRenameTitle(d.title || "")
                    }}
                    onDuplicate={() => handleDuplicate(d)}
                    onDelete={() => handleMoveToTrash(d)}
                    chats={chatSessionsByDraftId.get(d.id) ?? []}
                    activeChatId={activeChatId}
                    isExpanded={expandedDocumentIds.has(d.id)}
                    onToggleExpand={() => handleToggleDocumentExpanded(d.id)}
                    onSelectChat={(chatId) => handleOpenChat(d.id, chatId)}
                    onNewChat={() => handleNewChat(d.id)}
                  />
                ))}
              </SidebarSection>
            )}

            {/* 📁 Folders Section */}
            <SidebarSection
              id="folders"
              title="Folders"
              defaultOpen={true}
              action={
                <button
                  type="button"
                  onClick={() => {
                    folderCrud.openCreateFolder()
                  }}
                  title="Create new folder"
                  aria-label="Create new folder"
                  className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <PlusIcon className="size-3" weight="bold" />
                </button>
              }
            >
              {folderTree.length > 0 ? (
                folderTree.map((item: FolderTreeItemType) => (
                  <FolderTreeItem
                    key={item.id}
                    item={item}
                    isExpanded={expandedFolderIds.has(item.id)}
                    onToggleExpand={() => handleToggleFolderExpanded(item.id)}
                    activeDraftId={currentDraftId}
                    draftsInFolder={draftsByFolderId.get(item.id) ?? []}
                    expandedFolderIds={expandedFolderIds}
                    onToggleFolderExpanded={handleToggleFolderExpanded}
                    draftsByFolderId={draftsByFolderId}
                    pinnedIds={pinnedIds}
                    chatSessionsByDraftId={chatSessionsByDraftId}
                    expandedDocumentIds={expandedDocumentIds}
                    activeChatId={activeChatId}
                    onSelectDraft={handleOpenDraft}
                    onToggleDocumentExpanded={handleToggleDocumentExpanded}
                    onSelectChat={handleOpenChat}
                    onNewChat={handleNewChat}
                    onTogglePinDraft={handleTogglePin}
                    onRenameDraft={(d) => {
                      setRenameTarget(d)
                      setRenameTitle(d.title || "")
                    }}
                    onDuplicateDraft={handleDuplicate}
                    onDeleteDraft={handleMoveToTrash}
                    onCreateDraftInFolder={(fId) => handleCreateNewDraft(fId)}
                    onCreateSubfolder={(parentFId) => {
                      folderCrud.openCreateFolder(parentFId)
                    }}
                    onRenameFolder={(fId, curName) => {
                      folderCrud.openRenameFolder({ id: fId, name: curName })
                    }}
                    onChangeFolderColor={(fId, color) => {
                      void folderCrud.updateFolderMutation.mutateAsync({ id: fId, input: { color } })
                    }}
                    onDeleteFolder={(fId) => folderCrud.openDeleteFolder(fId)}
                    onDropDraftToFolder={handleDropDraftToFolder}
                  />
                ))
              ) : (
                <p className="px-2.5 py-1 text-[11px] text-muted-foreground/50 italic">
                  No folders yet
                </p>
              )}
            </SidebarSection>

            {/* 📄 Documents are the project-level items; chats live beneath them. */}
            {recentDrafts.length > 0 && (
              <SidebarSection
                id="recents"
                title="Documents"
                defaultOpen={true}
                action={
                  <button
                    type="button"
                    onClick={() => handleCreateNewDraft()}
                    title="Create new document"
                    aria-label="Create new document"
                    className="size-5 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    <PlusIcon className="size-3" weight="bold" />
                  </button>
                }
              >
                {recentDrafts.slice(0, 20).map((d) => (
                  <SidebarDocItem
                    key={d.id}
                    doc={d}
                    isSelected={currentDraftId === d.id}
                    isPinned={pinnedIdSet.has(d.id)}
                    onSelect={() => handleOpenDraft(d.id)}
                    onTogglePin={(e) => handleTogglePin(d.id, e)}
                    onRename={() => {
                      setRenameTarget(d)
                      setRenameTitle(d.title || "")
                    }}
                    onDuplicate={() => handleDuplicate(d)}
                    onDelete={() => handleMoveToTrash(d)}
                    chats={chatSessionsByDraftId.get(d.id) ?? []}
                    activeChatId={activeChatId}
                    isExpanded={expandedDocumentIds.has(d.id)}
                    onToggleExpand={() => handleToggleDocumentExpanded(d.id)}
                    onSelectChat={(chatId) => handleOpenChat(d.id, chatId)}
                    onNewChat={() => handleNewChat(d.id)}
                  />
                ))}
              </SidebarSection>
            )}

            {/* 🗑️ Trash & Recovery Section */}
            <SidebarTrash
              trashed={trashedList}
              onRestore={handleRestoreFromTrash}
              onPermanentDelete={handlePermanentDelete}
              onEmptyTrash={handleEmptyTrash}
            />

            {children}
          </>
        )}
      </div>

      {/* Footer actions and profile */}
      <div className="shrink-0 border-t border-border/40 p-3">
        {user && user.plan !== "premium" && (
          <Button
            variant="secondary"
            onClick={handleUpgrade}
            disabled={upgrading}
            className="w-full h-8.5 mb-2 text-xs font-medium rounded-lg"
          >
            {upgrading ? "Opening checkout…" : "Start Free Trial"}
          </Button>
        )}
        <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => fileInputRef.current?.click()} title="Import document" aria-label="Import document" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
            <UploadSimpleIcon className="size-4" />
          </button>
          <button type="button" onClick={() => setTemplatePickerOpen(true)} title="Templates" aria-label="Templates" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer">
            <SquaresFourIcon className="size-4" />
          </button>
          <Link to="/help" title="Help Center" aria-label="Help Center" className={cn("size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors", isActive("/help") && "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground")}>
            <QuestionIcon className="size-4" />
          </Link>
          <Link to="/privacy" title="Privacy" aria-label="Privacy" className={cn("size-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 transition-colors", isActive("/privacy") && "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground")}>
            <ShieldIcon className="size-4" />
          </Link>
        </div>
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger title="Profile" aria-label="Profile" className="size-8 flex items-center justify-center rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors outline-none">
              <Avatar className="size-6 shrink-0">
                {user.avatar_url ? (
                  <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                ) : (
                  <AvatarFallback className="text-xs">
                    {(user.name ?? user.email).charAt(0).toUpperCase()}
                  </AvatarFallback>
                )}
              </Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side={isMobile ? "top" : "right"} className="w-48">
              <DropdownMenuItem onClick={() => navigate({ to: "/settings" })} className="gap-2 text-xs">
                <GearSixIcon className="size-3.5 text-muted-foreground" />
                Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
              {([
                { value: "light" as const, label: "Light", icon: SunIcon },
                { value: "dark" as const, label: "Dark", icon: MoonIcon },
                { value: "system" as const, label: "System", icon: MonitorIcon },
              ]).map(({ value, label, icon: Icon }) => (
                <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2 text-xs">
                  <Icon className={cn("size-3.5", theme === value && "text-primary")} />
                  <span className={cn(theme === value && "font-medium")}>{label}</span>
                  {theme === value && <span className="ml-auto text-primary">✓</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={async () => {
                  await signOut()
                  window.location.reload()
                }}
                className="gap-2 text-xs text-destructive focus:text-destructive"
              >
                <SignInIcon className="size-3.5 rotate-180" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs w-full h-8.5 rounded-lg"
            onClick={() => { setSearchQuery(""); onClose?.(); setSignInOpen(true) }}
          >
            <SignInIcon data-icon="inline-start" className="size-3.5" />
            Sign in
          </Button>
        )}
        </div>
      </div>

      <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to sync your drafts and unlock more features." />

      {/* Template Picker Dialog. Do not mount or load it until requested. */}
      {templatePickerOpen && (
        <Suspense fallback={null}>
          <TemplatePicker
            open
            onOpenChange={setTemplatePickerOpen}
            onSelect={(template) => {
              setTemplatePickerOpen(false)
              onClose?.()
              navigate({
                to: "/new",
                search: { draft: genDraftId(), template: template.id },
              })
            }}
          />
        </Suspense>
      )}

      {/* Rename Document Dialog */}
      <Dialog open={renameTarget !== null} onOpenChange={(open) => { if (!open) setRenameTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename document</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="space-y-4 pt-2">
            <Input
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              placeholder="Document title"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRenameTarget(null)} disabled={renaming}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={renaming || !renameTitle.trim()}>
                {renaming ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <FolderCrudDialogs controller={folderCrud} />

      {/* Resizer Handle */}
      {onWidthChange && <SidebarResizer onWidthChange={onWidthChange} />}
    </div>
  )
}
