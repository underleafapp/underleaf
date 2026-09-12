import { createFileRoute } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import {
  ArrowCounterClockwiseIcon,
  ListIcon,
  SidebarSimpleIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { AppSidebar } from "@/features/navigation/app-sidebar"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import { deleteDrafts, updateDraftMetadata } from "@/editor/document/repository"
import { isDesktop } from "@/lib/desktop-env"
import {
  emptyTrash as emptyTrashStorage,
  getTrashedDrafts,
  removeFromTrash as removeFromTrashStorage,
  restoreFromTrash as restoreFromTrashStorage,
  getSidebarVisibility,
  setSidebarVisibility,
  type TrashedDraftMeta,
} from "@/lib/sidebar-storage"
import { useSidebarWidth } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"
import { selectDrafts } from "@/features/documents/selectors"

export const Route = createFileRoute("/trash")({
  component: TrashPage,
})

function TrashPage() {
  const queryClient = useQueryClient()
  const [sidebarWidth] = useSidebarWidth()
  const desktop = isDesktop()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [showSidebar, setShowSidebar] = useState(() => getSidebarVisibility())
  const [hoveredSidebar, setHoveredSidebar] = useState(false)
  const [desktopTrashedList, setDesktopTrashedList] = useState<TrashedDraftMeta[]>(() => desktop ? getTrashedDrafts() : [])

  useEffect(() => {
    const handleFocus = () => {
      if (desktop) setDesktopTrashedList(getTrashedDrafts())
    }
    window.addEventListener("focus", handleFocus)
    return () => window.removeEventListener("focus", handleFocus)
  }, [desktop])

  const { data: trashedDraftMetas = [], isLoading } = useDraftMetas({
    trashedOnly: true,
    enabled: !desktop,
  })

  const trashed = useMemo<TrashedDraftMeta[]>(() => {
    const source = desktop
      ? desktopTrashedList.map((draft) => ({ ...draft, trashed: true }))
      : trashedDraftMetas
    return selectDrafts(source, { includeTrashed: true, trashedOnly: true }).map((draft) => ({
        id: draft.id,
        title: draft.title || "Untitled",
        updatedAt: draft.updatedAt,
        nodeCount: draft.nodeCount,
        deletedAt: draft.deletedAt ?? draft.trashedAt ?? draft.updatedAt,
      }))
  }, [desktop, desktopTrashedList, trashedDraftMetas])

  const handleRestore = async (id: string) => {
    try {
      if (desktop) {
        const restored = restoreFromTrashStorage(id)
        if (!restored) return
        setDesktopTrashedList(getTrashedDrafts())
      } else {
        await updateDraftMetadata({ ids: [id], trashed: false })
      }
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document restored")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to restore document")
    }
  }

  const handlePermanentDelete = async (id: string) => {
    try {
      await deleteDrafts([id])
      if (desktop) {
        removeFromTrashStorage(id)
        setDesktopTrashedList(getTrashedDrafts())
      }
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Document deleted permanently")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete document")
    }
  }

  const handleEmptyTrash = async () => {
    const ids = trashed.map((draft) => draft.id)
    if (ids.length === 0) return
    try {
      await deleteDrafts(ids)
      if (desktop) {
        emptyTrashStorage()
        setDesktopTrashedList([])
      }
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      toast.success("Trash emptied")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to empty trash")
    }
  }

  const handleSidebarVisibility = (visible: boolean) => {
    setShowSidebar(visible)
    setSidebarVisibility(visible)
  }

  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        {!showSidebar && (
          <div
            aria-hidden="true"
            onMouseEnter={() => setHoveredSidebar(true)}
            className="fixed inset-y-0 left-0 z-40 hidden w-3 md:block"
          />
        )}
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside
            style={{ width: showSidebar || hoveredSidebar ? `${sidebarWidth}px` : 0 }}
            onMouseLeave={() => {
              if (!showSidebar && hoveredSidebar) setHoveredSidebar(false)
            }}
            className={cn(
              "hidden md:flex flex-col shrink-0 bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60 transition-opacity duration-200 overflow-hidden",
              hoveredSidebar && !showSidebar && "fixed inset-y-0 left-0 z-50 shadow-xl",
            )}
          >
            {(showSidebar || hoveredSidebar) && (
              <AppSidebar
                onClose={() => setSheetOpen(false)}
                onToggleCollapse={() => handleSidebarVisibility(false)}
              />
            )}
          </aside>

          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </SheetContent>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs">
            <div className="flex items-center justify-between gap-2 px-4 md:px-6 py-3 shrink-0 border-b border-border/50">
              <div className="flex items-center gap-2 min-w-0">
                {!showSidebar && (
                  <button
                    type="button"
                    onClick={() => handleSidebarVisibility(true)}
                    aria-label="Show sidebar"
                    title="Show sidebar"
                    className="hidden md:flex size-8 items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 shrink-0"
                  >
                    <SidebarSimpleIcon className="size-4" />
                  </button>
                )}
                <SheetTrigger className="md:hidden size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0">
                  <ListIcon className="size-5" />
                </SheetTrigger>
                <div className="min-w-0">
                  <h1 className="text-base md:text-lg font-semibold tracking-tight truncate">Trash</h1>
                  <p className="text-xs text-muted-foreground mt-0.5 hidden sm:block">
                    Recover or permanently delete documents
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-destructive hover:text-destructive"
                disabled={trashed.length === 0}
                onClick={() => void handleEmptyTrash()}
              >
                Empty trash
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6">
              <div className="pt-6">
                {isLoading ? (
                  <div className="space-y-2 animate-pulse">
                    {Array.from({ length: 3 }).map((_, index) => <div key={index} className="h-16 rounded-xl bg-muted" />)}
                  </div>
                ) : trashed.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <TrashIcon className="size-8 text-muted-foreground/40" />
                    <p className="mt-3 text-sm font-medium">Trash is empty</p>
                    <p className="mt-1 text-xs text-muted-foreground">Deleted documents will appear here.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {trashed.map((draft) => (
                      <div key={draft.id} className="flex items-center gap-3 rounded-xl border border-border/50 bg-card px-4 py-3">
                        <TrashIcon className="size-5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium" title={draft.title}>{draft.title || "Untitled"}</div>
                          <div className="text-xs text-muted-foreground/60">
                            {draft.nodeCount} node{draft.nodeCount !== 1 ? "s" : ""}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="gap-1.5 text-xs"
                            onClick={() => void handleRestore(draft.id)}
                          >
                            <ArrowCounterClockwiseIcon className="size-3.5" />
                            Restore
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-destructive"
                            aria-label={`Permanently delete ${draft.title || "document"}`}
                            onClick={() => void handlePermanentDelete(draft.id)}
                          >
                            <XIcon className="size-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </main>
        </Sheet>
      </div>
    </div>
  )
}
