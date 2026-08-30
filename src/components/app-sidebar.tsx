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
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import {
  useFolders,
  useCreateFolder,
  useUpdateFolder,
  useDeleteFolder,
  useMoveDraftsToFolder,
} from "@/hooks/use-folders"
import {
  deleteDrafts,
  renameDraft,
  duplicateDraft,
  type DraftMeta,
} from "@/editor/document/repository"
import { useQueryClient } from "@tanstack/react-query"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import { logger } from "@/lib/client-logger"
import { isMacOS } from "@/lib/desktop-env"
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
import { TemplatePicker } from "./template-picker"
import type { ReactNode } from "react"
import { useMemo, useState, useRef, useCallback, useEffect } from "react"

export interface AppSidebarProps {
  children?: ReactNode
  onClose?: () => void
  activeDraftId?: string | null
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

  // Local storage state for pinned favorites, trashed docs, and expanded folders
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedDraftIds())
  const [trashedList, setTrashedList] = useState<TrashedDraftMeta[]>(() => getTrashedDrafts())
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    () => new Set(getExpandedFolderIds())
  )

  // Folder modal state
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState("")
  const [renameFolderTarget, setRenameFolderTarget] = useState<{ id: string; name: string } | null>(null)
  const [renameFolderName, setRenameFolderName] = useState("")
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<string | null>(null)

  // Refresh pinned, trashed and expanded on focus
  useEffect(() => {
    const handleFocus = () => {
      setPinnedIds(getPinnedDraftIds())
      setTrashedList(getTrashedDrafts())
      setExpandedFolderIds(new Set(getExpandedFolderIds()))
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [])

  const { data: draftMetas = [] } = useDraftMetas()
  const { data: folders = [] } = useFolders()

  const createFolderMutation = useCreateFolder()
  const updateFolderMutation = useUpdateFolder()
  const deleteFolderMutation = useDeleteFolder()
  const moveDraftsMutation = useMoveDraftsToFolder()

  // Filter out trashed drafts from active list
  const trashedIdSet = useMemo(() => new Set(trashedList.map((t) => t.id)), [trashedList])
  const activeDrafts = useMemo(
    () => draftMetas.filter((d) => !trashedIdSet.has(d.id)),
    [draftMetas, trashedIdSet]
  )
  const pinnedIdSet = useMemo(() => new Set(pinnedIds), [pinnedIds])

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

  // Separate favorites vs unfiled recent drafts
  const favoriteDrafts = useMemo(
    () => activeDrafts.filter((d) => pinnedIdSet.has(d.id)),
    [activeDrafts, pinnedIdSet]
  )

  // Unfiled drafts are drafts at root level (without a folderId)
  const unfiledDrafts = useMemo(
    () => activeDrafts.filter((d) => !d.folderId),
    [activeDrafts]
  )

  const recentDrafts = useMemo(
    () => (favoriteDrafts.length > 0 ? unfiledDrafts.filter((d) => !pinnedIdSet.has(d.id)) : unfiledDrafts),
    [unfiledDrafts, favoriteDrafts.length, pinnedIdSet]
  )

  // Rename modal state
  const [renameTarget, setRenameTarget] = useState<DraftMeta | null>(null)
  const [renameTitle, setRenameTitle] = useState("")
  const [renaming, setRenaming] = useState(false)

  // Current active draft from prop or URL
  const currentDraftId = useMemo(() => {
    if (activeDraftId) return activeDraftId
    const searchParams = new URLSearchParams(location.search as unknown as string)
    return searchParams.get("draft")
  }, [activeDraftId, location.search])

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

  const handleTogglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    toggleDraftPinned(id)
    setPinnedIds(getPinnedDraftIds())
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

  const handleCreateFolderSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!newFolderName.trim()) return
    try {
      const created = await createFolderMutation.mutateAsync({
        name: newFolderName.trim(),
        parentId: newFolderParentId,
      })
      setFolderExpanded(created.id, true)
      if (newFolderParentId) setFolderExpanded(newFolderParentId, true)
      setExpandedFolderIds((prev) => new Set([...prev, created.id, ...(newFolderParentId ? [newFolderParentId] : [])]))
      setNewFolderOpen(false)
      setNewFolderName("")
      setNewFolderParentId(null)
    } catch {
      // Toast handled by hook
    }
  }

  const handleRenameFolderSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!renameFolderTarget || !renameFolderName.trim()) return
    try {
      await updateFolderMutation.mutateAsync({
        id: renameFolderTarget.id,
        input: { name: renameFolderName.trim() },
      })
      setRenameFolderTarget(null)
      setRenameFolderName("")
    } catch {
      // Toast handled by hook
    }
  }

  const handleDeleteFolderConfirm = async () => {
    if (!deleteFolderTarget) return
    try {
      await deleteFolderMutation.mutateAsync({ id: deleteFolderTarget, action: "move_to_root" })
      setDeleteFolderTarget(null)
    } catch {
      // Toast handled by hook
    }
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
    moveToTrashStorage(d)
    setPinnedIds(getPinnedDraftIds())
    setTrashedList(getTrashedDrafts())
    toast.success("Document moved to trash")
    if (currentDraftId === d.id) {
      navigate({ to: "/home" })
    }
  }

  const handleRestoreFromTrash = (id: string) => {
    const restored = restoreFromTrashStorage(id)
    setTrashedList(getTrashedDrafts())
    if (restored) {
      toast.success("Document restored")
    }
  }

  const handlePermanentDelete = async (id: string) => {
    try {
      removeFromTrashStorage(id)
      setTrashedList(getTrashedDrafts())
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
    const ids = emptyTrashStorage()
    setTrashedList([])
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

      const { saveDocumentV2 } = await import("@/editor/document/storage")
      const now = new Date().toISOString()

      if (file.name.endsWith(".docx") || file.name.endsWith(".pdf")) {
        const { importDocument } = await import("@/lib/document-import")
        const { importModelToPlateValue, materializeImportedPlateImages } = await import("@/lib/import-model-to-plate")
        const result = await importDocument(file, { localOcr: false })
        const plateNodes = importModelToPlateValue(result.items, { insertPageBreaks: file.name.endsWith(".pdf") })
        await materializeImportedPlateImages(plateNodes, newId)
        const saved = await saveDocumentV2({
          version: 2,
          schemaRevision: 2,
          id: newId,
          title,
          content: (plateNodes.length > 0 ? plateNodes : [{ id: crypto.randomUUID(), type: "p", children: [{ text: `Imported ${file.name}` }] }]) as any,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        })
        savedDraftId = saved.filePath ?? newId
      } else if (file.name.endsWith(".md") || file.name.endsWith(".markdown")) {
        const { importMarkdownToPlateValue } = await import("@/editor/export/markdown")
        const text = await file.text()
        const content = await importMarkdownToPlateValue(text, newId)
        const saved = await saveDocumentV2({
          version: 2,
          schemaRevision: 2,
          id: newId,
          title,
          content: content as any,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        })
        savedDraftId = saved.filePath ?? newId
      } else if (file.name.endsWith(".html") || file.name.endsWith(".htm")) {
        const { htmlToPlateValue } = await import("@/editor/export/html")
        const text = await file.text()
        const content = htmlToPlateValue(text)
        const saved = await saveDocumentV2({
          version: 2,
          schemaRevision: 2,
          id: newId,
          title,
          content: content as any,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        })
        savedDraftId = saved.filePath ?? newId
      } else {
        const text = await file.text()
        const saved = await saveDocumentV2({
          version: 2,
          schemaRevision: 2,
          id: newId,
          title,
          content: [{ id: crypto.randomUUID(), type: "p", children: [{ text }] }],
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        })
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
      <div className="px-3 pt-1 pb-2 shrink-0 space-y-2">
        <Button
          onClick={() => handleCreateNewDraft()}
          className="w-full h-8.5 rounded-xl text-xs font-medium gap-1.5 shadow-xs bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
          size="sm"
        >
          <PlusIcon className="size-3.5" weight="bold" />
          <span>New document</span>
        </Button>

      </div>

      <div className="border-t border-border/40 mx-3" />

      {/* Main Navigation Links */}
      <div className="px-3 pb-1 shrink-0 space-y-0.5 pt-2">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <button
            type="button"
            key={to}
            onClick={() => { setSearchQuery(""); onClose?.(); navigate({ to }) }}
            className={cn(
              "flex w-full items-center gap-2.5 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-left text-xs font-medium text-foreground/80 mac-sb-row",
              isActive(to) ? "bg-neutral-200/70 dark:bg-neutral-800/80 text-foreground font-semibold mac-sb-row-active" : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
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
            {/* ⭐ Starred Section */}
            <SidebarSection
                id="favorites"
                title="Starred"
                defaultOpen={true}
              >
                {favoriteDrafts.length > 0 ? favoriteDrafts.map((d) => (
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
                  />
                )) : (
                  <p className="px-2.5 py-1 text-[11px] text-muted-foreground/50 italic">No starred documents</p>
                )}
              </SidebarSection>

            {/* 📁 Folders Section */}
            <SidebarSection
              id="folders"
              title="Folders"
              defaultOpen={true}
              action={
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderParentId(null)
                    setNewFolderName("")
                    setNewFolderOpen(true)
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
                    onSelectDraft={handleOpenDraft}
                    onTogglePinDraft={handleTogglePin}
                    onRenameDraft={(d) => {
                      setRenameTarget(d)
                      setRenameTitle(d.title || "")
                    }}
                    onDuplicateDraft={handleDuplicate}
                    onDeleteDraft={handleMoveToTrash}
                    onCreateDraftInFolder={(fId) => handleCreateNewDraft(fId)}
                    onCreateSubfolder={(parentFId) => {
                      setNewFolderParentId(parentFId)
                      setNewFolderName("")
                      setNewFolderOpen(true)
                    }}
                    onRenameFolder={(fId, curName) => {
                      setRenameFolderTarget({ id: fId, name: curName })
                      setRenameFolderName(curName)
                    }}
                    onChangeFolderColor={(fId, color) => {
                      void updateFolderMutation.mutateAsync({ id: fId, input: { color } })
                    }}
                    onDeleteFolder={(fId) => setDeleteFolderTarget(fId)}
                    onDropDraftToFolder={handleDropDraftToFolder}
                  />
                ))
              ) : (
                <p className="px-2.5 py-1 text-[11px] text-muted-foreground/50 italic">
                  No folders yet
                </p>
              )}
            </SidebarSection>

            {/* 📄 Recent Unfiled Documents Section */}
            {recentDrafts.length > 0 && (
              <SidebarSection
                id="recents"
                title="Recents"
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

      {/* Template Picker Dialog */}
      <TemplatePicker
        open={templatePickerOpen}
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

      {/* Create New Folder Dialog */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{newFolderParentId ? "Create subfolder" : "Create new folder"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateFolderSubmit} className="space-y-4 pt-2">
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setNewFolderOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!newFolderName.trim() || createFolderMutation.isPending}
              >
                {createFolderMutation.isPending ? "Creating…" : "Create folder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Folder Dialog */}
      <Dialog open={renameFolderTarget !== null} onOpenChange={(open) => { if (!open) setRenameFolderTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename folder</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameFolderSubmit} className="space-y-4 pt-2">
            <Input
              value={renameFolderName}
              onChange={(e) => setRenameFolderName(e.target.value)}
              placeholder="Folder name"
              autoFocus
              className="h-9 text-sm"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setRenameFolderTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!renameFolderName.trim() || updateFolderMutation.isPending}
              >
                {updateFolderMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Folder Dialog */}
      <Dialog open={deleteFolderTarget !== null} onOpenChange={(open) => { if (!open) setDeleteFolderTarget(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete folder</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this folder? Any documents inside will be moved to the parent directory.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteFolderTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDeleteFolderConfirm}
              disabled={deleteFolderMutation.isPending}
            >
              {deleteFolderMutation.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resizer Handle */}
      {onWidthChange && <SidebarResizer onWidthChange={onWidthChange} />}
    </div>
  )
}
