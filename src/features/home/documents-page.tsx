import { useNavigate } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { useState, useEffect, useRef, useMemo } from "react"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import {
  PlusIcon,
  UploadIcon,
  TrashIcon,
  CaretDownIcon,
  PencilIcon,
  FileTextIcon,
  SquaresFourIcon,
  ListIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AppSidebar } from "@/components/app-sidebar"
import { getSidebarVisibility, setSidebarVisibility, useSidebarWidth } from "@/lib/sidebar-storage"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import {
  deleteDrafts,
  renameDraft,
  duplicateDraft,
  cloneWithFreshIds,
  type DraftMeta,
} from "@/editor/document/repository"
import { genDraftId, cn } from "@/lib/utils"
import { deleteLocalDocumentV2, saveDocumentV2, saveLocalDocumentV2 } from "@/editor/document/storage"
import { toIsoTimestamp, type UnderleafDocument } from "@/editor/document/schema"
import { isDesktop } from "@/lib/desktop-env"
import { importModelToPlateValue, materializeImportedPlateImages } from "@/lib/import-model-to-plate"
import { releaseImportPreviews, type DocumentImportResult } from "@/lib/import-model"
import { DocumentImportReviewDialog } from "@/components/document-import-review-dialog"
import { mergeCloudOcrResult } from "@/lib/document-import"
import { getBuiltInTemplates, getStartingTemplate } from "@/lib/template-registry"
import { toast } from "sonner"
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

import { Analytics } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"
import { getPdfImportLimits } from "@/lib/plan-limits"
import type { TemplateDefinition } from "@/types/template"

import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { TemplateDetailSheet } from "@/components/template-detail-sheet"
import { useMarketplaceTemplates } from "./use-marketplace-templates"
import { importFileWithRegistry, HOME_IMPORT_ACCEPT } from "@/features/imports/import-registry"
import { commitImportReview, updateImportReview, type ImportPipelineResult } from "@/features/imports/import-pipeline"
import { selectDrafts } from "@/features/documents/selectors"
import { useHomeDisplaySettings } from "./use-home-display-settings"
import { HomeDocumentView } from "./home-document-view"
import { HomeTemplateView, type MarketplaceCategory, type MarketplaceSort } from "./home-template-view"

export { DocumentsPage }

const DEFAULT_ACCEPT = HOME_IMPORT_ACCEPT

type HomeTab = "documents" | "templates"

function DocumentsPage() {
  const navigate = useNavigate()
  const [sidebarWidth] = useSidebarWidth()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { data: queryDrafts, isError, error, isLoading } = useDraftMetas()
  const drafts = queryDrafts ?? []

  const loadErrorReportedRef = useRef(false)
  const [dragOver, setDragOver] = useState(false)
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null)
  const [renameTitle, setRenameTitle] = useState("")

  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)
  const [activeTab, setActiveTab] = useState<HomeTab>("documents")

  const [sheetOpen, setSheetOpen] = useState(false)
  const [hoveredSidebar, setHoveredSidebar] = useState(false)
  const [showSidebar, setShowSidebar] = useState(() => getSidebarVisibility())

  const { sortBy, setSortBy, documentView, setDocumentView } = useHomeDisplaySettings()

  const [marketCategory, setMarketCategory] = useState<MarketplaceCategory>("all")
  const [marketSort, setMarketSort] = useState<MarketplaceSort>("top")
  const [marketSearch, setMarketSearch] = useState("")
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateDefinition | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [pdfImport, setPdfImport] = useState<{ file: File; result: DocumentImportResult; pipeline?: ImportPipelineResult } | null>(null)

  const [isDeleting, setIsDeleting] = useState(false)

  const {
    templates: marketTemplates,
    loading: marketLoading,
    error: marketError,
    cursor: marketCursor,
    upvotingIds,
    fetchTemplates: fetchMarketTemplates,
    handleSearch: handleMarketSearch,
    clearSearch: handleClearSearch,
    upvote: handleUpvote,
  } = useMarketplaceTemplates(
    activeTab === "templates",
    marketCategory,
    marketSort,
    marketSearch,
    (updated) => setSelectedTemplate((current) => current?.id === updated.id ? updated : current),
  )

  useEffect(() => {
    return () => {
      if (pdfImport) {
        releaseImportPreviews(pdfImport.result.items)
      }
    }
  }, [pdfImport])

  useEffect(() => {
    if (!isError) {
      loadErrorReportedRef.current = false
      return
    }
    if (loadErrorReportedRef.current) return
    loadErrorReportedRef.current = true
    const msg = error instanceof Error ? error.message : String(error)
    logger.warn(`[home] failed to load documents: ${msg}`)
    captureSentryException(error instanceof Error ? error : new Error(String(error)), { context: "homeLoadDrafts" })
    toast.error("Failed to load documents")
  }, [isError, error])

  useEffect(() => {
    if (renameTarget) {
      setRenameTitle(renameTarget.title)
    }
  }, [renameTarget])

  const handleUseTemplate = async (template: TemplateDefinition) => {
    setDetailOpen(false)
    setSelectedTemplate(null)
    try {
      const draftId = genDraftId()
      const now = new Date().toISOString()
      const doc: UnderleafDocument = {
        version: 2,
        schemaRevision: 2,
        id: draftId,
        title: template.name || "Untitled",
        content: cloneWithFreshIds(template.content) as any,
        publishing: template.pdfDefaults ? { ...template.pdfDefaults } : {},
        variables: [],
        createdAt: now,
        updatedAt: now,
      }
      const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      void navigate({ to: "/new", search: { draft: saved.filePath ?? draftId } })
    } catch {
      handleNewDraft(template.id)
    }
  }

  const handleNewDraft = 
    (template?: string | TemplateDefinition) => {
      if (typeof template === "object" && template !== null) {
        void handleUseTemplate(template)
        return
      }
      const def = getStartingTemplate(template)
      const tid = def.id
      const newId = genDraftId()

      navigate({
        to: "/new",
        search: { draft: newId, template: tid, isNew: true },
      })
    }

  const handleOpenDraft = 
    (id: string) => {
      navigate({ to: "/new", search: { draft: id } })
    }

  const toggleSelect = 
    (id: string) => {
      setSelected((prev) => {
        const next = new Set(prev)
        if (next.has(id)) {
          next.delete(id)
        } else {
          next.add(id)
        }
        return next
      })
    }

  const handleSelectAll = 
    () => {
      setSelected(new Set(visibleDrafts.map((d) => d.id)))
    }

  const handleDeselectAll = 
    () => {
      setSelected(new Set())
    }

  const handleExitSelection = 
    () => {
      setSelectionMode(false)
      setSelected(new Set())
    }

  const handleDeleteDrafts = 
    async (ids: string[]) => {
      if (ids.length === 0) {
        setDeleteTargets(null)
        return
      }
      setIsDeleting(true)
      try {
        await deleteDrafts(ids)
        for (let i = 0; i < ids.length; i++) Analytics.draftDeleted()
        queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) => prev?.filter((d) => !ids.includes(d.id)) ?? prev)
        setSelected((prev) => {
          if (prev.size === 0) return prev
          const next = new Set(prev)
          for (const id of ids) next.delete(id)
          return next
        })
        toast.success(ids.length === 1 ? "Document deleted" : `${ids.length} documents deleted`)
        void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      } catch (err) {
        logger.warn(`[home] deleteDrafts failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "homeDeleteDrafts" })
        toast.error(ids.length === 1 ? "Failed to delete document" : "Failed to delete documents")
      } finally {
        setIsDeleting(false)
        setDeleteTargets(null)
      }
    }

  const handleRenameDraft = 
    async (id: string, newTitle: string) => {
      if (!newTitle.trim()) {
        toast.error("Title cannot be empty")
        return
      }
      try {
        await renameDraft(id, newTitle.trim())
        queryClient.setQueryData<DraftMeta[]>(["draft-metas"], (prev) => prev?.map((d) => (d.id === id ? { ...d, title: newTitle.trim() } : d)) ?? prev)
        toast.success("Document renamed")
        void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      } catch (err) {
        logger.warn(`[home] renameDraft failed: ${err instanceof Error ? err.message : String(err)}`)
        captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "homeRenameDraft" })
        toast.error("Failed to rename document")
      }
      setRenameTarget(null)
    }

  const requestCloudOcr = async (pageNumbers: number[]): Promise<void> => {
    const source = pdfImport
    if (!source || source.result.source !== "pdf") return
    if (!user || user.plan === "anonymous") throw new Error("Sign in to use cloud OCR")
    const { extractScannedPages } = await import("@/lib/pdf-import/vision")
    const cloud = await extractScannedPages(source.file, { pageNumbers, isAuthenticated: true })
    setPdfImport((current) => {
      if (!current) return current
      const result = mergeCloudOcrResult(current.result, cloud, pageNumbers)
      return {
        ...current,
        result,
        pipeline: current.pipeline ? updateImportReview(current.pipeline, result) : undefined,
      }
    })
  }

  const handleFileImport = async (file: File) => {
    const loadingToast = toast.loading(`Importing "${file.name}"...`)
    try {
      const imported = await importFileWithRegistry(file, {
        desktop: isDesktop(),
        onProgress: ({ stage, completed, total }) => {
          const pct = stage === "extract" || stage === "local-ocr"
            ? Math.round((completed / Math.max(1, total)) * 100)
            : 100
          toast.loading(`${stage === "local-ocr" ? "Recovering text locally" : "Extracting structure from document"}... ${pct}%`, { id: "home-import" })
        },
      })
      toast.dismiss(loadingToast)
      toast.dismiss("home-import")

      if (imported.kind === "review") {
        setPdfImport({ file: imported.file, result: imported.result, pipeline: imported.pipeline })
        Analytics.fileImported(imported.format, imported.result.items.length, {
          pageCount: imported.result.totalPages,
          warningCount: imported.result.warnings?.length ?? 0,
          durationMs: imported.result.stats?.durationMs,
          ...(imported.format === "pdf" ? {
            partial: imported.result.pages.some((page) => page.engine === "failed"),
            localOcr: true,
          } : {}),
        })
        return
      }

      Analytics.fileImported(imported.format, imported.nodeCount)
      toast.success(`Imported "${file.name.replace(/\.[^.]+$/, "")}"`)
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
      await navigate({ to: "/new", search: { draft: imported.draftId } })
    } catch (err) {
      toast.dismiss(loadingToast)
      toast.dismiss("home-import")
      const message = err instanceof Error ? err.message : "Failed to import file"
      toast.error(message)
    }
  }
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!user && !isDesktop()) return
    const types = e.dataTransfer?.types ? Array.from(e.dataTransfer.types) : []
    if (types.length > 0 && !types.includes("Files")) return
    dragCounterRef.current++
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setDragOver(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (dragCounterRef.current > 0) {
      dragCounterRef.current--
    }
    if (dragCounterRef.current === 0) {
      setDragOver(false)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleDrop = 
    async (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDragOver(false)
      dragCounterRef.current = 0

      if (!user && !isDesktop()) return

      const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
      if (files.length === 0) return

      if (files.length > 1) {
        toast.error("Please import one file at a time")
        return
      }

      await handleFileImport(files[0])
    }

  const handleFileSelect = 
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (fileInputRef.current) fileInputRef.current.accept = DEFAULT_ACCEPT
      if (!files || files.length === 0) return
      if (!user && !isDesktop()) return
      await handleFileImport(files[0])
      e.target.value = ""
    }

  const templates = getBuiltInTemplates()

  const sortedDrafts = useMemo(() => selectDrafts(drafts, { sortBy }), [drafts, sortBy])

  const visibleDrafts = sortedDrafts

  const handleDuplicateDraft = async (draft: DraftMeta) => {
    try {
      await duplicateDraft(draft.id)
      toast.success("Document duplicated")
      void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
    } catch (err) {
      logger.warn(`[home] duplicateDraft failed: ${err instanceof Error ? err.message : String(err)}`)
      toast.error("Failed to duplicate document")
    }
  }

  const handlePreviewTemplate = (template: TemplateDefinition) => {
    setSelectedTemplate(template)
    setDetailOpen(true)
  }

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <Card className="border-2 border-dashed border-primary/50 p-12 text-center shadow-lg">
            <UploadIcon className="size-10 mx-auto text-primary mb-3" />
            <p className="text-sm font-medium">Drop your file here</p>
            <p className="text-xs text-muted-foreground mt-1">.underleaf, .pdf, .docx, code, or images</p>
          </Card>
        </div>
      )}
      <input ref={fileInputRef} type="file" accept={DEFAULT_ACCEPT} className="hidden" onChange={handleFileSelect} />
      <div className="flex flex-1 min-h-0 relative">
        {!showSidebar && <div aria-hidden="true" onMouseEnter={() => setHoveredSidebar(true)} className="fixed inset-y-0 left-0 z-40 hidden w-3 md:block" />}
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside style={{ width: showSidebar || hoveredSidebar ? String(sidebarWidth) + "px" : 0 }} onMouseLeave={() => { if (!showSidebar && hoveredSidebar) setHoveredSidebar(false) }} className={cn("hidden md:flex flex-col shrink-0 bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60 transition-opacity duration-200 overflow-hidden", hoveredSidebar && !showSidebar && "fixed inset-y-0 left-0 z-50 shadow-xl")}>
            {(showSidebar || hoveredSidebar) && <AppSidebar onClose={() => setSheetOpen(false)} onToggleCollapse={() => { setShowSidebar(false); setSidebarVisibility(false) }} />}
          </aside>
          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}><AppSidebar onClose={() => setSheetOpen(false)} /></SheetContent>
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs">
            <div className="flex items-center justify-between px-4 md:px-6 py-3 shrink-0 border-b border-border/50">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {!showSidebar && <button type="button" onClick={() => { setShowSidebar(true); setSidebarVisibility(true) }} aria-label="Show sidebar" title="Show sidebar" className="hidden md:flex size-8 items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 shrink-0"><SidebarSimpleIcon className="size-4" /></button>}
                <SheetTrigger className="md:hidden size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0"><ListIcon className="size-5" /></SheetTrigger>
                <div className="flex-1 flex justify-center md:justify-start"><Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as HomeTab)} className="flex items-center"><TabsList className="h-9 rounded-full p-0 bg-muted/40 dark:bg-neutral-800/50 border border-border/30 shadow-none"><TabsTrigger value="documents" className="h-full rounded-full px-4 text-xs font-medium border-none shadow-none data-active:bg-background dark:data-active:bg-neutral-700 data-active:text-foreground data-active:shadow-sm transition-all duration-200 gap-1.5"><FileTextIcon className="size-3.5" />My Documents</TabsTrigger><TabsTrigger value="templates" className="h-full rounded-full px-4 text-xs font-medium border-none shadow-none data-active:bg-background dark:data-active:bg-neutral-700 data-active:text-foreground data-active:shadow-sm transition-all duration-200 gap-1.5"><SquaresFourIcon className="size-3.5" />Templates</TabsTrigger></TabsList></Tabs></div>
              </div>
              <div className="flex items-center gap-2">
                <div className="md:hidden flex items-center gap-1"><DropdownMenu><DropdownMenuTrigger aria-label="Create or import" className="size-8.5 rounded-full flex items-center justify-center bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs outline-none cursor-pointer"><PlusIcon className="size-4" weight="bold" /></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-48"><DropdownMenuItem onClick={() => handleNewDraft()} className="gap-2 text-xs"><FileTextIcon className="size-4 text-muted-foreground" />New document</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={() => fileInputRef.current?.click()} className="gap-2 text-xs"><UploadIcon className="size-4 text-muted-foreground" />Import file</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
                <div className="hidden md:flex items-center gap-2">{(user || isDesktop()) && <DropdownMenu><DropdownMenuTrigger className="flex items-center gap-1 text-xs rounded-full h-8.5 px-3 bg-secondary text-secondary-foreground hover:bg-accent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-open:bg-accent">Import<CaretDownIcon className="size-3" /></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-44"><DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".underleaf"; input.click() } }}>.underleaf file</DropdownMenuItem><DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".pdf"; input.click() } }}>PDF document</DropdownMenuItem><DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".docx"; input.click() } }}>Word document</DropdownMenuItem><DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = DEFAULT_ACCEPT; input.click() } }}>All supported files…</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}<Button size="sm" className="gap-1.5 text-xs rounded-full h-8.5" onClick={() => handleNewDraft()}><PlusIcon weight="regular" className="size-3.5" />New document</Button></div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6">
              {activeTab === "documents" && <HomeDocumentView isLoading={isLoading} visibleDrafts={visibleDrafts} templates={templates} sortBy={sortBy} documentView={documentView} selectionMode={selectionMode} selected={selected} onSortChange={setSortBy} onViewChange={setDocumentView} onStartSelection={() => { setSelectionMode(true); setSelected(new Set()) }} onSelectAll={handleSelectAll} onDeselectAll={handleDeselectAll} onDeleteSelected={() => setDeleteTargets([...selected])} onExitSelection={handleExitSelection} onOpenDraft={handleOpenDraft} onToggleSelect={toggleSelect} onRename={(draft) => setRenameTarget({ id: draft.id, title: draft.title })} onDuplicate={handleDuplicateDraft} onDelete={(id) => setDeleteTargets([id])} onUseTemplate={handleNewDraft} />}
              {activeTab === "templates" && <HomeTemplateView templates={marketTemplates} loading={marketLoading} error={marketError} cursor={marketCursor} search={marketSearch} category={marketCategory} sort={marketSort} upvotingIds={upvotingIds} onSortChange={setMarketSort} onSearchChange={setMarketSearch} onSearch={handleMarketSearch} onClearSearch={handleClearSearch} onCategoryChange={setMarketCategory} onRetry={() => void fetchMarketTemplates(false)} onLoadMore={() => void fetchMarketTemplates(true)} onUse={handleUseTemplate} onPreview={handlePreviewTemplate} onUpvote={handleUpvote} />}
            </div>
          </main>
        </Sheet>
      </div>
      <div className="md:hidden fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] right-6 z-40"><DropdownMenu><DropdownMenuTrigger aria-label="Create new" className="flex items-center gap-1.5 rounded-full h-11 px-4 shadow-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-all font-medium text-xs cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"><PlusIcon weight="bold" className="size-4" /><span>New</span></DropdownMenuTrigger><DropdownMenuContent align="end" side="top" className="w-48 mb-2"><DropdownMenuItem onClick={() => handleNewDraft()} className="gap-2 text-xs"><FileTextIcon className="size-4 text-muted-foreground" />New document</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={() => fileInputRef.current?.click()} className="gap-2 text-xs"><UploadIcon className="size-4 text-muted-foreground" />Import file</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
      <TemplateDetailSheet template={selectedTemplate} open={detailOpen} onOpenChange={(open) => { setDetailOpen(open); if (!open) setSelectedTemplate(null) }} onUse={handleUseTemplate} onUpvote={handleUpvote} hasUpvoted={selectedTemplate?.hasUpvoted} isUpvoting={selectedTemplate ? upvotingIds.has(selectedTemplate.id) : false} />
      <Dialog open={!!deleteTargets} onOpenChange={(open) => { if (!open) setDeleteTargets(null) }}><DialogContent className="sm:max-w-sm"><DialogHeader><DialogTitle>{deleteTargets?.length === 1 ? "Delete document" : "Delete " + (deleteTargets?.length ?? "") + " documents"}</DialogTitle><DialogDescription>{deleteTargets?.length === 1 ? "Are you sure you want to delete this document? This action cannot be undone." : "Are you sure you want to delete these " + deleteTargets?.length + " documents? This action cannot be undone."}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setDeleteTargets(null)}>Cancel</Button><Button variant="destructive" disabled={isDeleting} onClick={() => deleteTargets && handleDeleteDrafts(deleteTargets)}><TrashIcon data-icon="inline-start" />{isDeleting ? "Deleting…" : deleteTargets?.length === 1 ? "Delete" : "Delete (" + deleteTargets?.length + ")"}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={!!renameTarget} onOpenChange={(open) => { if (!open) setRenameTarget(null) }}><DialogContent className="sm:max-w-sm"><DialogHeader><DialogTitle>Rename document</DialogTitle><DialogDescription>Enter a new name for this document.</DialogDescription></DialogHeader><div className="px-6 pb-4"><Input value={renameTitle} onChange={(event) => setRenameTitle(event.target.value)} placeholder="Document title" className="w-full" onKeyDown={(event) => { if (event.key === "Enter" && renameTarget) void handleRenameDraft(renameTarget.id, renameTitle) }} autoFocus /></div><DialogFooter><Button variant="outline" onClick={() => setRenameTarget(null)}>Cancel</Button><Button onClick={() => renameTarget && void handleRenameDraft(renameTarget.id, renameTitle)}><PencilIcon data-icon="inline-start" />Rename</Button></DialogFooter></DialogContent></Dialog>
      <DocumentImportReviewDialog pipeline={pdfImport?.pipeline} open={pdfImport !== null} file={pdfImport?.file as File} result={pdfImport?.result as DocumentImportResult} limits={getPdfImportLimits(user?.plan)} onCancel={() => { if (pdfImport) releaseImportPreviews(pdfImport.result.items); setPdfImport(null) }} cloudOcrPages={pdfImport?.result.source === "pdf" ? pdfImport.result.pages.filter((page) => page.engine === "failed").map((page) => page.number) : []} onCloudOcr={Boolean(user && user.plan !== "anonymous") ? requestCloudOcr : undefined} onNewDraft={async (items, options) => {
        const source = pdfImport
        if (!source) throw new Error("Import session expired. Please select the file again.")
        if (source.pipeline) {
          const saved = await commitImportReview(source.pipeline, items, { desktop: isDesktop(), insertPageBreaks: options.insertPageBreaks })
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          setPdfImport(null)
          await navigate({ to: "/new", search: { draft: saved.draftId } })
          toast.success('Imported "' + source.result.title + '"')
          return
        }
        const content = importModelToPlateValue(items, options)
        if (content.length === 0) throw new Error("The selected content could not be converted into Plate content")
        const newId = genDraftId()
        const now = toIsoTimestamp()
        const doc: UnderleafDocument = { version: 2, schemaRevision: 2, id: newId, title: source.result.title, content: content as any, variables: [], publishing: {}, createdAt: now, updatedAt: now }
        const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
        const draftPath = saved.filePath ?? newId
        try {
          await materializeImportedPlateImages(content, newId)
          if (isDesktop()) await saveLocalDocumentV2({ ...doc, content: content as any, updatedAt: toIsoTimestamp() }, { filePath: draftPath })
          else await saveDocumentV2({ ...doc, content: content as any, updatedAt: toIsoTimestamp() }, { clientVersion: saved.version })
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
        } catch (error) {
          captureSentryException(error instanceof Error ? error : new Error(String(error)), { context: "pdfImport" })
          if (isDesktop()) await deleteLocalDocumentV2(draftPath).catch(() => {})
          else await deleteDrafts([newId]).catch(() => {})
          throw error
        } finally {
          releaseImportPreviews(source.result.items)
        }
        setPdfImport(null)
        try {
          await navigate({ to: "/new", search: { draft: draftPath } })
          toast.success('Imported "' + source.result.title + '"')
        } catch (error) {
          captureSentryException(error instanceof Error ? error : new Error(String(error)), { context: "pdfImport" })
          toast.error("The document was created, but opening it failed. Find it in your documents list.")
        }
      }} />
    </div>
  )
}
