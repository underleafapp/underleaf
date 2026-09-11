import { useNavigate, useLocation } from "@tanstack/react-router"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { genDraftId, cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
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
  renameDraft,
  duplicateDraft,
  updateDraftMetadata,
  type DraftMeta,
} from "@/editor/document/repository"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import { isDesktop } from "@/lib/desktop-env"
import {
  getPinnedDraftIds,
  toggleDraftPinned,
  getTrashedDrafts,
  moveToTrash as moveToTrashStorage,
} from "@/lib/sidebar-storage"
import { SidebarResizer } from "./sidebar/sidebar-resizer"
import type { SessionListItem } from "@/types/session"
import type { ReactNode } from "react"
import { lazy, Suspense, useMemo, useState, useRef, useCallback, useEffect } from "react"
import { SidebarDocumentTree } from "./sidebar/sidebar-document-tree"
import { SidebarProjectControls } from "./sidebar/sidebar-project-controls"
import { SidebarAccountFooter } from "./sidebar/sidebar-account-footer"
import { importSidebarFile } from "@/features/imports/sidebar-import"
import { selectDrafts, selectPinnedDrafts, selectRecentDrafts } from "@/features/documents/selectors"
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
  contentOnly?: boolean
  className?: string
  width?: number
  onWidthChange?: (width: number) => void
}

export function AppSidebar({
  children,
  onClose,
  activeDraftId,
  activeChatId = null,
  onToggleCollapse,
  contentOnly = false,
  className,
  width: _width,
  onWidthChange,
}: AppSidebarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [searchQuery, setSearchQuery] = useState("")
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)

  // Native desktop documents do not have a server metadata endpoint. Keep the
  // old local metadata store as a narrowly scoped fallback for that surface;
  // web state below comes exclusively from the draft metadata query.
  const desktop = isDesktop()
  const [desktopPinnedIds, setDesktopPinnedIds] = useState<string[]>(() => desktop ? getPinnedDraftIds() : [])
  const [desktopTrashedIds, setDesktopTrashedIds] = useState<string[]>(() => desktop ? getTrashedDrafts().map((draft) => draft.id) : [])

  // Refresh desktop-only metadata on focus.
  useEffect(() => {
    const handleFocus = () => {
      if (desktop) {
        setDesktopPinnedIds(getPinnedDraftIds())
        setDesktopTrashedIds(getTrashedDrafts().map((draft) => draft.id))
      }
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [desktop])

  const { data: draftMetas = [] } = useDraftMetas()
  const { data: chatSessions = [] } = useChatSessions()
  const activeDrafts = useMemo(
    () => selectDrafts(draftMetas.filter((d) => !desktopTrashedIds.includes(d.id))),
    [desktopTrashedIds, draftMetas]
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
  const pinnedDrafts = useMemo(
    () => desktop
      ? activeDrafts.filter((draft) => desktopPinnedIds.includes(draft.id))
      : selectPinnedDrafts(activeDrafts),
    [activeDrafts, desktop, desktopPinnedIds]
  )

  const pinnedIdSet = useMemo(
    () => new Set(pinnedDrafts.map((draft) => draft.id)),
    [pinnedDrafts]
  )

  const recentDrafts = useMemo(
    () => selectRecentDrafts(activeDrafts, pinnedIdSet),
    [activeDrafts, pinnedDrafts.length, pinnedIdSet]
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

  const handleCreateNewDraft = () => {
    const newId = genDraftId()
    setSearchQuery("")
    onClose?.()
    navigate({
      to: "/new",
      search: { draft: newId, isNew: true },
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
      setDesktopTrashedIds(getTrashedDrafts().map((draft) => draft.id))
      toast.success("Document moved to trash")
    } else {
      metadataMutation.mutate({ ids: [d.id], starred: false, trashed: true })
      toast.success("Document moved to trash")
    }
    if (currentDraftId === d.id) {
      navigate({ to: "/home" })
    }
  }

  // File import handling (via button or drop)
  const handleImportFile = async (file: File) => {
    const loadingToast = toast.loading(`Importing "${file.name}"...`)
    try {
      const draftId = await importSidebarFile(file, { desktop })
      toast.dismiss(loadingToast)
      toast.success(`Imported "${file.name}"`)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      onClose?.()
      navigate({ to: "/new", search: { draft: draftId } })
    } catch (error) {
      toast.dismiss(loadingToast)
      toast.error(error instanceof Error ? error.message : "Failed to import file")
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
      <SidebarProjectControls
        contentOnly={contentOnly}
        searchQuery={searchQuery}
        fileInputRef={fileInputRef}
        onSearchChange={setSearchQuery}
        onCreateNewDraft={handleCreateNewDraft}
        onImportFile={(file) => void handleImportFile(file)}
        onNavigate={(to) => navigate({ to })}
        onClose={onClose}
        onToggleCollapse={onToggleCollapse}
        isActive={isActive}
      />
      <SidebarDocumentTree
        hasQuery={hasQuery}
        matchingDrafts={matchingDrafts}
        matchingGuides={matchingGuides}
        pinnedDrafts={pinnedDrafts}
        recentDrafts={recentDrafts}
        pinnedIdSet={pinnedIdSet}
        currentDraftId={currentDraftId}
        activeChatId={activeChatId}
        chatSessionsByDraftId={chatSessionsByDraftId}
        expandedDocumentIds={expandedDocumentIds}
        children={children}
        onOpenDraft={handleOpenDraft}
        onOpenGuide={(slug) => { setSearchQuery(""); onClose?.(); navigate({ to: "/help/$topic", params: { topic: slug } }) }}
        onTogglePin={handleTogglePin}
        onRename={(draft) => { setRenameTarget(draft); setRenameTitle(draft.title || "") }}
        onDuplicate={(draft) => void handleDuplicate(draft)}
        onDelete={handleMoveToTrash}
        onToggleExpanded={handleToggleDocumentExpanded}
        onOpenChat={handleOpenChat}
        onNewChat={handleNewChat}
        onCreateNewDraft={handleCreateNewDraft}
      />
      <SidebarAccountFooter
        onImport={() => fileInputRef.current?.click()}
        onOpenTemplates={() => setTemplatePickerOpen(true)}
        onClose={onClose}
        isActive={isActive}
      />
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

      {/* Resizer Handle */}
      {!contentOnly && onWidthChange && <SidebarResizer onWidthChange={onWidthChange} />}
    </div>
  )
}
