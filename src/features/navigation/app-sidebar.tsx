import { useNavigate, useLocation } from "@tanstack/react-router"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { genDraftId } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import {
  renameDraft,
  duplicateDraft,
  updateDraftMetadata,
  type DraftMeta,
} from "@/editor/document/repository"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { guides } from "@/lib/help-content"
import type { ReactNode } from "react"
import { lazy, Suspense, useMemo, useState, useRef } from "react"
import { SidebarShell } from "@/components/sidebar/sidebar-shell"
import type { SidebarShellActions } from "@/components/sidebar/sidebar-view-model"
import { createSidebarViewModel } from "@/components/sidebar/sidebar-view-model"
import { importSidebarFile } from "@/features/imports/sidebar-import"
import { HOME_IMPORT_ACCEPT } from "@/features/imports/import-registry"
import { selectDrafts, selectPinnedDrafts, selectRecentDrafts } from "@/features/documents/selectors"
// The picker and its template data are only needed after an explicit user
// action. Keeping this import lazy prevents template UI from contributing to
// every editor's startup path while retaining the complete picker behavior.
const TemplatePicker = lazy(() => import("@/components/template-picker").then((module) => ({ default: module.TemplatePicker })))

export interface AppSidebarProps {
  children?: ReactNode
  onClose?: () => void
  activeDraftId?: string | null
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

  const { data: draftMetas = [] } = useDraftMetas()
  const activeDrafts = useMemo(
    () => selectDrafts(draftMetas),
    [draftMetas]
  )
  const pinnedDrafts = useMemo(
    () => selectPinnedDrafts(activeDrafts),
    [activeDrafts]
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
    onError: (_error, _patch, context) => {
      context?.previous.forEach(([key, value]) => queryClient.setQueryData(key, value))
      toast.error("Failed to update document. Please try again.")
    },
  })

  const q = searchQuery.toLowerCase().trim()
  const hasQuery = q.length > 0

  const guideSearchIndex = useMemo(() => createFuzzyIndex(guides, ["title", "description"]), [])

  const matchingDrafts = useMemo(
    () => hasQuery
      ? selectDrafts(activeDrafts, { query: searchQuery, sortBy: "updated-desc" })
      : [],
    [activeDrafts, hasQuery, searchQuery],
  )

  const matchingGuides = useMemo(
    () => hasQuery
      ? filterWithFallback(guides, guideSearchIndex, searchQuery, (g) => [g.title, g.description])
      : [],
    [guideSearchIndex, hasQuery, searchQuery],
  )

  const viewModel = useMemo(() => createSidebarViewModel({
    contentOnly,
    searchQuery,
    matchingDrafts,
    matchingGuides,
    pinnedDrafts,
    recentDrafts,
    pinnedIdSet,
    currentDraftId,
  }), [
    contentOnly,
    currentDraftId,
    matchingDrafts,
    matchingGuides,
    pinnedDrafts,
    pinnedIdSet,
    recentDrafts,
    searchQuery,
  ])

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

  const handleTogglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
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
      toast.error("Failed to rename document. Please try again.")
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
      toast.error("Failed to duplicate document. Please try again.")
    }
  }

  const handleMoveToTrash = (d: DraftMeta) => {
    metadataMutation.mutate({ ids: [d.id], starred: false, trashed: true })
    toast.success("Document moved to trash")
    if (currentDraftId === d.id) {
      navigate({ to: "/home" })
    }
  }

  // File import handling (via button or drop)
  const handleImportFile = async (file: File) => {
    const loadingToast = toast.loading(`Importing "${file.name}"...`)
    try {
      const draftId = await importSidebarFile(file, {})
      toast.dismiss(loadingToast)
      toast.success(`Imported "${file.name}"`)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      onClose?.()
      navigate({ to: "/new", search: { draft: draftId } })
    } catch (error) {
      toast.dismiss(loadingToast)
      toast.error(error instanceof Error && (
        error.message === "No content could be extracted from this PDF" ||
        error.message === "No content could be extracted from this Word document"
      ) ? error.message : "Failed to import file. Please try again.")
    }
  }
  const actions: SidebarShellActions = {
    onSearchChange: setSearchQuery,
    onCreateNewDraft: handleCreateNewDraft,
    onImportFile: (file) => { void handleImportFile(file) },
    onImport: () => fileInputRef.current?.click(),
    onNavigate: (to) => navigate({ to }),
    onClose,
    onToggleCollapse,
    isActive,
    onOpenDraft: handleOpenDraft,
    onOpenGuide: (slug) => {
      setSearchQuery("")
      onClose?.()
      navigate({ to: "/help/$topic", params: { topic: slug } })
    },
    onTogglePin: handleTogglePin,
    onRename: (draft) => { setRenameTarget(draft); setRenameTitle(draft.title || "") },
    onDuplicate: (draft) => { void handleDuplicate(draft) },
    onDelete: handleMoveToTrash,
    onOpenTemplates: () => setTemplatePickerOpen(true),
  }

  return (
    <SidebarShell
      viewModel={viewModel}
      actions={actions}
      fileInputRef={fileInputRef}
      importAccept={HOME_IMPORT_ACCEPT}
      onWidthChange={onWidthChange}
      className={className}
      overlays={(
        <>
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
        </>
      )}
    >
      {children}
    </SidebarShell>
  )
}
