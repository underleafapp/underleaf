import { createFileRoute, useNavigate } from "@tanstack/react-router"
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
  BookIcon,
  CodeIcon,
  NotePencilIcon,
  FlaskIcon,
  SortAscendingIcon,
  SortDescendingIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
  XIcon,
  ListIcon,
  FolderPlusIcon,
  ArrowsLeftRightIcon,
  HouseSimpleIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AppSidebar } from "@/components/app-sidebar"
import { useSidebarWidth } from "@/lib/sidebar-storage"
import { useDraftMetas } from "@/hooks/use-draft-metas"
import {
  useFolders,
  useMoveDraftsToFolder,
} from "@/hooks/use-folders"
import { FolderCard } from "@/components/folder/folder-card"
import { MoveToFolderDialog } from "@/components/folder/move-to-folder-dialog"
import { FolderCrudDialogs, useFolderCrud } from "@/components/folder/folder-crud-dialogs"
import { getFolderBreadcrumbs, type Folder, type BreadcrumbFolder } from "@/types/folder"
import {
  deleteDrafts,
  renameDraft,
  duplicateDraft,
  cloneWithFreshIds,
  type DraftMeta,
} from "@/editor/document/repository"
import { genDraftId, cn } from "@/lib/utils"
import { deleteLocalDocumentV2, saveDocumentV2, saveLocalDocumentV2 } from "@/editor/document/storage"
import { toIsoTimestamp, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@/editor/document/schema"
import { isDesktop } from "@/lib/desktop-env"
import { importModelToPlateValue, materializeImportedPlateImages } from "@/lib/import-model-to-plate"
import { releaseImportPreviews, type DocumentImportResult } from "@/lib/import-model"
import { DocumentImportReviewDialog } from "@/components/document-import-review-dialog"
import { importDocument, mergeCloudOcrResult } from "@/lib/document-import"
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

import { isImageFile, validateImageFile } from "@/lib/validation"
import { uploadWithRetry } from "@/lib/upload-service"
import { assertImageDecodable } from "@/lib/image-compression"
import { isCodeFile, EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { Analytics } from "@/lib/analytics"
import { useAuth } from "@/lib/auth"
import { getPdfImportLimits } from "@/lib/plan-limits"
import type { TemplateDefinition } from "@/types/template"

import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { DraftCard, DraftCardSkeleton, type DraftViewMode } from "@/components/draft-card"
import { TemplateCard, TemplateCardSkeleton } from "@/components/template-card"
import { TemplateDetailSheet } from "@/components/template-detail-sheet"
import { listMarketplaceTemplates, toggleUpvote } from "@/lib/marketplace"

export const Route = createFileRoute("/home")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { folder?: string } = {}
    if (typeof search.folder === "string") result.folder = search.folder
    return result
  },
  component: DocumentsPage,
})

const DEFAULT_ACCEPT = ".underleaf,.pdf,.docx,.ts,.tsx,.js,.jsx,.py,.rs,.go,.java,.c,.cpp,.h,.hpp,.css,.html,.json,.md,.txt,.sh,.bash,.rb,.php,.swift,.kt,.scala,.sql,.r,.yaml,.yml,.toml,.xml,.svelte,.vue,.astro,image/*"

type SortOption = "updated-desc" | "updated-asc" | "title-asc" | "title-desc" | "nodes-desc" | "nodes-asc"

const SORT_OPTIONS: { value: SortOption; label: string; icon: typeof SortAscendingIcon }[] = [
  { value: "updated-desc", label: "Most Recent", icon: SortDescendingIcon },
  { value: "updated-asc", label: "Oldest First", icon: SortAscendingIcon },
  { value: "title-asc", label: "Name A\u2013Z", icon: SortAscendingIcon },
  { value: "title-desc", label: "Name Z\u2013A", icon: SortDescendingIcon },
  { value: "nodes-desc", label: "Most Nodes", icon: SortDescendingIcon },
  { value: "nodes-asc", label: "Fewest Nodes", icon: SortAscendingIcon },
]

type HomeTab = "documents" | "templates"

function DocumentsPage() {
  const navigate = useNavigate()
  const [sidebarWidth] = useSidebarWidth()
  const search = typeof Route.useSearch === "function" ? Route.useSearch() : {}
  const currentFolderId = (search as { folder?: string })?.folder ?? null
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { data: queryDrafts, isError, error, isLoading } = useDraftMetas()
  const drafts = queryDrafts ?? []
  const { data: folders = [] } = useFolders()
  const moveDraftsMutation = useMoveDraftsToFolder()

  const loadErrorReportedRef = useRef(false)
  const [dragOver, setDragOver] = useState(false)
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null)
  const [renameTitle, setRenameTitle] = useState("")

  const [moveToFolderDraftIds, setMoveToFolderDraftIds] = useState<string[] | null>(null)

  const folderCrud = useFolderCrud({
    onDeleted: (folderId) => {
      if (currentFolderId === folderId) {
        void navigate({ to: "/home", search: { folder: undefined } })
      }
    },
  })

  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)
  const [activeTab, setActiveTab] = useState<HomeTab>("documents")

  const [sheetOpen, setSheetOpen] = useState(false)
  const [hoveredSidebar, setHoveredSidebar] = useState(false)
  const [showSidebar, setShowSidebar] = useState(() => {
    try {
      return localStorage.getItem("underleaf:show-home-sidebar") !== "false"
    } catch {
      return true
    }
  })

  const currentSubfolders = useMemo(
    () => folders.filter((f) => f.parentId === (currentFolderId ?? null)),
    [folders, currentFolderId]
  )

  const breadcrumbs = useMemo(
    () => getFolderBreadcrumbs(folders, currentFolderId),
    [folders, currentFolderId]
  )

  const currentFolder = useMemo(
    () => (currentFolderId ? folders.find((f) => f.id === currentFolderId) : null),
    [folders, currentFolderId]
  )

  const [sortBy, setSortBy] = useState<SortOption>(() => {
    if (typeof localStorage === "undefined") return "updated-desc"
    try {
      const stored = localStorage.getItem("underleaf:document-sort")
      const options: SortOption[] = ["updated-desc", "updated-asc", "title-asc", "title-desc", "nodes-desc", "nodes-asc"]
      return (options as string[]).includes(stored ?? "") ? (stored as SortOption) : "updated-desc"
    } catch {
      return "updated-desc"
    }
  })

  const [documentView, setDocumentView] = useState<DraftViewMode>(() => {
    if (typeof localStorage === "undefined") return "grid"
    try {
      return localStorage.getItem("underleaf:document-view") === "list" ? "list" : "grid"
    } catch {
      return "grid"
    }
  })
  const [documentSearch, setDocumentSearch] = useState("")

  // Marketplace state
  const [marketTemplates, setMarketTemplates] = useState<TemplateDefinition[]>([])
  const [marketLoading, setMarketLoading] = useState(false)
  const [marketError, setMarketError] = useState<string | null>(null)
  const [marketCursor, setMarketCursor] = useState<string | null>(null)
  const [marketCategory, setMarketCategory] = useState("all")
  const [marketSort, setMarketSort] = useState<"top" | "upvotes" | "usage" | "newest" | "name">("top")
  const [marketSearch, setMarketSearch] = useState("")
  const marketRequestIdRef = useRef(0)
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateDefinition | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [pdfImport, setPdfImport] = useState<{ file: File; result: DocumentImportResult } | null>(null)

  const [isDeleting, setIsDeleting] = useState(false)
  const [upvotingIds, setUpvotingIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    setSelectionMode(false)
    setSelected(new Set())
  }, [currentFolderId])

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
    try {
      localStorage.setItem("underleaf:document-sort", sortBy)
    } catch (err) {
      logger.warn("[home] localStorage write failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "localStorage_write_sort" })
    }
  }, [sortBy])

  useEffect(() => {
    try {
      localStorage.setItem("underleaf:document-view", documentView)
    } catch (err) {
      logger.warn("[home] localStorage write failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "localStorage_write_view" })
    }
  }, [documentView])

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
        folderId: currentFolderId ?? null,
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
        search: currentFolderId
          ? { draft: newId, template: tid, folder: currentFolderId, isNew: true }
          : { draft: newId, template: tid, isNew: true },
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
    setPdfImport((current) => current ? { ...current, result: mergeCloudOcrResult(current.result, cloud, pageNumbers) } : current)
  }

  const handleFileImport = 
    async (file: File) => {
      if (file.name.endsWith(".underleaf")) {
        try {
          const text = await file.text()
          const parsed = JSON.parse(text) as unknown
          const validation = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parsed)
          if (!validation.success) throw new Error("unsupported legacy format")
          const json = validation.data
          const newId = genDraftId()
          const now = toIsoTimestamp()
          const doc: UnderleafDocument = { ...json, id: newId, createdAt: json.createdAt || now, updatedAt: now }
          const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
          Analytics.fileImported("underleaf", json.content.length)
          toast.success(`Imported "${json.title || file.name}"`)
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          await navigate({ to: "/new", search: { draft: saved.filePath ?? newId } })
          return
        } catch (error) {
          toast.error(error instanceof Error && error.message === "unsupported legacy format" ? "Unsupported legacy format. This .underleaf file cannot be imported." : "Invalid .underleaf file")
          return
        }
      }

      if (file.name.endsWith(".md") || file.name.endsWith(".markdown")) {
        const newId = genDraftId()
        try {
          const text = await file.text()
          const { importMarkdownToPlateValue, materializeMarkdownImages } = await import("@/editor/export/markdown")
          // Persist the draft with its original URLs before uploading remote
          // assets. If the later upload/final save fails, no object is left
          // under an ID that never existed in the drafts table.
          const content = await importMarkdownToPlateValue(text, newId, undefined, { materialize: false })
          const title = file.name.replace(/\.(md|markdown)$/i, "")
          const now = toIsoTimestamp()
          const draft: UnderleafDocument = {
            version: 2,
            schemaRevision: 2,
            id: newId,
            title,
            content: content as any,
            folderId: currentFolderId ?? null,
            variables: [],
            publishing: {},
            createdAt: now,
            updatedAt: now,
          }
          const saved = isDesktop() ? await saveLocalDocumentV2(draft) : await saveDocumentV2(draft)
          try {
            await materializeMarkdownImages(content, newId)
            if (isDesktop()) {
              await saveLocalDocumentV2({ ...draft, content: content as any, updatedAt: toIsoTimestamp() })
            } else {
              await saveDocumentV2({ ...draft, content: content as any, updatedAt: toIsoTimestamp() }, { clientVersion: saved.version })
            }
          } catch (materializeErr) {
            try {
              await deleteDrafts([newId])
            } catch {}
            throw materializeErr
          }
          Analytics.fileImported("markdown", content.length)
          toast.success(`Imported "${title}"`)
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          await navigate({ to: "/new", search: { draft: saved.filePath ?? newId } })
          return
        } catch (e) {
          if (e instanceof Error && e.name === "MarkdownAssetError") {
            const failures = (e as { failures?: string[] }).failures ?? []
            toast.error(failures[0] || e.message)
          } else {
            toast.error("Failed to import Markdown file")
          }
          return
        }
      }

      if (file.name.endsWith(".html") || file.name.endsWith(".htm")) {
        try {
          const text = await file.text()
          const { htmlToPlateValue } = await import("@/editor/export/html")
          const content = htmlToPlateValue(text)
          const newId = genDraftId()
          const title = file.name.replace(/\.(html|htm)$/i, "")
          const now = toIsoTimestamp()
          const doc: UnderleafDocument = {
            version: 2,
            schemaRevision: 2,
            id: newId,
            title,
            content: content as any,
            folderId: currentFolderId ?? null,
            variables: [],
            publishing: {},
            createdAt: now,
            updatedAt: now,
          }
          const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
          Analytics.fileImported("html", content.length)
          toast.success(`Imported "${title}"`)
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          await navigate({ to: "/new", search: { draft: saved.filePath ?? newId } })
          return
        } catch (e) {
          toast.error("Failed to import HTML file")
          return
        }
      }

      if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
        const loadingToast = toast.loading("Extracting structure from PDF...")
        try {
          const result = await importDocument(file, {
            localOcr: true,
            onProgress: ({ stage, completed, total }) => {
              const pct = stage === "extracting" || stage === "local-ocr" ? Math.round((completed / Math.max(1, total)) * 100) : 100
              toast.loading(`${stage === "local-ocr" ? "Recovering text locally" : "Extracting structure from PDF"}... ${pct}%`, { id: "home-import" })
            },
          })
          toast.dismiss(loadingToast)
          toast.dismiss("home-import")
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
          toast.dismiss("home-import")
          toast.error(err?.message || "Failed to import PDF")
        }
        return
      }

      if (file.name.endsWith(".docx")) {
        const loadingToast = toast.loading("Converting Word document...")
        try {
          const result = await importDocument(file, { localOcr: false })
          toast.dismiss(loadingToast)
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
          toast.error(err?.message || "Failed to import Word document")
        }
        return
      }

      if (isCodeFile(file)) {
        if (file.size > 1024 * 1024) {
          toast.error(`${file.name}: File must be smaller than 1MB`)
          return
        }
        const code = await file.text()
        const ext = file.name.split(".").pop()?.toLowerCase() || ""
        const language = EXTENSION_TO_LANGUAGE[ext] || ext
        const newId = genDraftId()
        const title = file.name.replace(/\.[^.]+$/, "")
        const now = toIsoTimestamp()
        const codeLines = code.split("\n")
        const content = [
          {
            id: crypto.randomUUID(),
            type: "code_block",
            lang: language,
            children: codeLines.map((line) => ({
              type: "code_line",
              children: [{ text: line }],
            })),
          },
        ]
        const doc: UnderleafDocument = {
          version: 2,
          schemaRevision: 2,
          id: newId,
          title,
          content: content as any,
          folderId: currentFolderId ?? null,
          variables: [],
          publishing: {},
          createdAt: now,
          updatedAt: now,
        }
        const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
        Analytics.fileImported("code", 1)
        toast.success(`Imported code from "${file.name}"`)
        void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
        navigate({ to: "/new", search: { draft: saved.filePath ?? newId } })
        return
      }

      if (isImageFile(file)) {
        const error = validateImageFile(file)
        if (error) {
          toast.error(error)
          return
        }
        try {
          await assertImageDecodable(file)
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "This image couldn't be opened in your browser.")
          return
        }
        const blockId = crypto.randomUUID()
        const newId = genDraftId()
        const loadingToast = toast.loading("Uploading image...")
        try {
          const result = await uploadWithRetry(blockId, file, {
            type: "draft-image",
            draftId: newId,
            compress: true,
          })
          toast.dismiss(loadingToast)
          const title = file.name.replace(/\.[^.]+$/, "")
          const now = toIsoTimestamp()
          const content = [
            {
              id: blockId,
              type: "img",
              url: result.url,
              children: [{ text: "" }],
            },
          ]
          const doc: UnderleafDocument = {
            version: 2,
            schemaRevision: 2,
            id: newId,
            title,
            content: content as any,
            folderId: currentFolderId ?? null,
            variables: [],
            publishing: {},
            createdAt: now,
            updatedAt: now,
          }
          const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
          Analytics.fileImported("image", 1)
          toast.success(`Imported image "${file.name}"`)
          void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          navigate({ to: "/new", search: { draft: saved.filePath ?? newId } })
        } catch (err) {
          toast.dismiss(loadingToast)
          toast.error(err instanceof Error ? err.message : "Failed to upload image")
        }
        return
      }

      toast.error("Unsupported file type. Accepted: .underleaf, .pdf, .docx, code files, and images.")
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

  const TEMPLATE_ICONS: Record<string, typeof FileTextIcon> = {
    "file-text": FileTextIcon,
    "book": BookIcon,
    "code": CodeIcon,
    "note-pencil": NotePencilIcon,
    "flask": FlaskIcon,
  }

  const filteredDrafts = useMemo(() => {
    if (currentFolderId) {
      return drafts.filter((d) => d.folderId === currentFolderId)
    }
    return drafts.filter((d) => !d.folderId)
  }, [drafts, currentFolderId])

  const sortedDrafts = useMemo(() => {
    const toTime = (val: unknown): number => {
      if (typeof val === "number") return Number.isFinite(val) ? val : 0
      if (typeof val === "string") {
        const t = Date.parse(val)
        return Number.isFinite(t) ? t : 0
      }
      return 0
    }
    const sorted = [...filteredDrafts]
    switch (sortBy) {
      case "updated-desc": return sorted.sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt))
      case "updated-asc": return sorted.sort((a, b) => toTime(a.updatedAt) - toTime(b.updatedAt))
      case "title-asc": return sorted.sort((a, b) => a.title.localeCompare(b.title))
      case "title-desc": return sorted.sort((a, b) => b.title.localeCompare(a.title))
      case "nodes-desc": return sorted.sort((a, b) => (b.nodeCount || 0) - (a.nodeCount || 0))
      case "nodes-asc": return sorted.sort((a, b) => (a.nodeCount || 0) - (b.nodeCount || 0))
    }
  }, [filteredDrafts, sortBy])

  const visibleDrafts = useMemo(() => {
    const query = documentSearch.trim().toLocaleLowerCase()
    if (!query) return sortedDrafts
    return sortedDrafts.filter((draft) => draft.title.toLocaleLowerCase().includes(query))
  }, [sortedDrafts, documentSearch])

  // Marketplace data fetching
  const fetchMarketTemplates = async (append = false, overrideSearch?: string) => {
    const requestId = ++marketRequestIdRef.current
    setMarketLoading(true)
    setMarketError(null)
    const activeSearch = overrideSearch !== undefined ? overrideSearch : marketSearch
    try {
      const result = await listMarketplaceTemplates({
        category: marketCategory === "all" ? undefined : marketCategory,
        sort: marketSort,
        search: activeSearch || undefined,
        cursor: append ? marketCursor ?? undefined : undefined,
      })
      if (requestId !== marketRequestIdRef.current) return
      if (append) {
        setMarketTemplates((prev) => [...prev, ...result.templates])
      } else {
        setMarketTemplates(result.templates)
      }
      setMarketCursor(result.nextCursor)
    } catch (err) {
      if (requestId !== marketRequestIdRef.current) return
      logger.warn(`[home] fetchMarketTemplates failed: ${err instanceof Error ? err.message : String(err)}`)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "fetchMarketTemplates" })
      setMarketError("Failed to load templates")
    } finally {
      if (requestId === marketRequestIdRef.current) setMarketLoading(false)
    }
  }

  // Keep a ref to the latest fetch function so callbacks always get fresh state
  const fetchTemplatesRef = useRef(fetchMarketTemplates)
  useEffect(() => { fetchTemplatesRef.current = fetchMarketTemplates }, [fetchMarketTemplates])

  useEffect(() => {
    if (activeTab === "templates") {
      setMarketCursor(null)
      fetchMarketTemplates(false)
    }
  }, [activeTab, marketCategory, marketSort])

  useEffect(() => {
    if (activeTab === "templates") Analytics.marketplaceOpened()
  }, [activeTab])

  const handleMarketSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (marketSearch.trim()) Analytics.marketplaceSearched(marketSearch.trim())
    setMarketCursor(null)
    fetchMarketTemplates(false)
  }

  const handlePreviewTemplate = (template: TemplateDefinition) => {
    setSelectedTemplate(template)
    setDetailOpen(true)
  }

  const handleClearSearch = () => {
    setMarketSearch("")
    setMarketCursor(null)
    void fetchMarketTemplates(false, "")
  }

  const handleUpvote = async (template: TemplateDefinition) => {
    if (upvotingIds.has(template.id)) return
    setUpvotingIds((prev) => new Set(prev).add(template.id))
    try {
      const result = await toggleUpvote(template.id)
      Analytics.templateUpvoted(template.id)
      setMarketTemplates((prev) =>
        prev.map((t) =>
          t.id === template.id
            ? { ...t, upvotes: result.upvotes, hasUpvoted: result.upvoted }
            : t
        )
      )
      if (selectedTemplate?.id === template.id) {
        setSelectedTemplate((prev) =>
          prev ? { ...prev, upvotes: result.upvotes, hasUpvoted: result.upvoted } : prev
        )
      }
    } catch (err) {
      logger.warn(`[home] toggleUpvote failed: ${err instanceof Error ? err.message : String(err)}`)
      toast.error(err instanceof Error && err.message !== "Failed to toggle upvote" ? err.message : "Failed to toggle upvote")
    } finally {
      setUpvotingIds((prev) => {
        const next = new Set(prev)
        next.delete(template.id)
        return next
      })
    }
  }

  const categoryFilters = ["all", "academic", "technical", "report", "blank", "custom"]
  const categoryLabels: Record<string, string> = {
    all: "All",
    blank: "Blank",
    academic: "Academic",
    report: "Report",
    technical: "Technical",
    custom: "Custom",
  }
  const marketSortOptions = ["top", "upvotes", "usage", "newest", "name"] as const
  const marketSortLabels: Record<string, string> = {
    top: "Top",
    upvotes: "Most Upvoted",
    usage: "Most Used",
    newest: "Newest",
    name: "Name",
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
            <p className="text-xs text-muted-foreground mt-1">
              .underleaf, .pdf, .docx, code, or images
            </p>
          </Card>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".underleaf,.pdf,.docx,.ts,.tsx,.js,.jsx,.py,.rs,.go,.java,.c,.cpp,.h,.hpp,.css,.html,.json,.md,.txt,.sh,.bash,.rb,.php,.swift,.kt,.scala,.sql,.r,.yaml,.yml,.toml,.xml,.svelte,.vue,.astro,image/*"
        className="hidden"
        onChange={handleFileSelect}
      />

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
                onToggleCollapse={() => {
                  setShowSidebar(false)
                  try {
                    localStorage.setItem("underleaf:show-home-sidebar", "false")
                  } catch {}
                }}
              />
            )}
          </aside>

          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </SheetContent>

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs">
          <div className="flex items-center justify-between px-4 md:px-6 py-3 shrink-0 border-b border-border/50">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {!showSidebar && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSidebar(true)
                    try {
                      localStorage.setItem("underleaf:show-home-sidebar", "true")
                    } catch {}
                  }}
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
              <div className="flex-1 flex justify-center md:justify-start">
                <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as HomeTab)} className="flex items-center">
                <TabsList className="h-9 rounded-full p-0 bg-muted/40 dark:bg-neutral-800/50 border border-border/30 shadow-none">
                  <TabsTrigger value="documents" className="h-full rounded-full px-4 text-xs font-medium border-none shadow-none data-active:bg-background dark:data-active:bg-neutral-700 data-active:text-foreground data-active:shadow-sm transition-all duration-200 gap-1.5">
                    <FileTextIcon className="size-3.5" />
                    My Documents
                  </TabsTrigger>
                  <TabsTrigger value="templates" className="h-full rounded-full px-4 text-xs font-medium border-none shadow-none data-active:bg-background dark:data-active:bg-neutral-700 data-active:text-foreground data-active:shadow-sm transition-all duration-200 gap-1.5">
                    <SquaresFourIcon className="size-3.5" />
                    Templates
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              </div>
          </div>

            <div className="flex items-center gap-2">
              <div className="md:hidden flex items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label="Create or import"
                    className="size-8.5 rounded-full flex items-center justify-center bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs outline-none cursor-pointer"
                  >
                    <PlusIcon className="size-4" weight="bold" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => handleNewDraft()} className="gap-2 text-xs">
                      <FileTextIcon className="size-4 text-muted-foreground" />
                      New document
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        folderCrud.openCreateFolder(currentFolderId)
                      }}
                      className="gap-2 text-xs"
                    >
                      <FolderPlusIcon className="size-4 text-muted-foreground" />
                      New folder
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => {
                        const input = fileInputRef.current
                        if (input) {
                          input.accept = DEFAULT_ACCEPT
                          input.click()
                        }
                      }}
                      className="gap-2 text-xs"
                    >
                      <UploadIcon className="size-4 text-muted-foreground" />
                      Import file
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="hidden md:flex items-center gap-2">
                {(user || isDesktop()) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger className="flex items-center gap-1 text-xs rounded-full h-8.5 px-3 bg-secondary text-secondary-foreground hover:bg-accent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-open:bg-accent">
                      Import
                      <CaretDownIcon className="size-3" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".underleaf"; input.click() } }}>
                        .underleaf file
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".pdf"; input.click() } }}>
                        PDF document
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = ".docx"; input.click() } }}>
                        Word document
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => { const input = fileInputRef.current; if (input) { input.accept = DEFAULT_ACCEPT; input.click() } }}>
                        All supported files…
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs rounded-full h-8.5"
                  onClick={() => {
                    folderCrud.openCreateFolder(currentFolderId)
                  }}
                >
                  <FolderPlusIcon weight="regular" className="size-3.5" />
                  New folder
                </Button>
                <Button
                  size="sm"
                  className="gap-1.5 text-xs rounded-full h-8.5"
                  onClick={() => handleNewDraft()}
                >
                  <PlusIcon weight="regular" className="size-3.5" />
                  New document
                </Button>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6">
            {activeTab === "documents" && (
              <div className="pt-6">
                {/* Breadcrumbs Navigation */}
                {currentFolderId && (
                  <div className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground flex-wrap">
                    <button
                      type="button"
                      onClick={() => navigate({ to: "/home", search: { folder: undefined } })}
                      className="hover:text-foreground transition-colors flex items-center gap-1 cursor-pointer font-medium"
                    >
                      <HouseSimpleIcon className="size-3.5" />
                      <span>All Documents</span>
                    </button>
                    {breadcrumbs.map((b: BreadcrumbFolder, idx: number) => {
                      const isLast = idx === breadcrumbs.length - 1
                      return (
                        <div key={b.id} className="flex items-center gap-1.5">
                          <span className="text-muted-foreground/40">/</span>
                          {isLast ? (
                            <span className="font-semibold text-foreground">{b.name}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => navigate({ to: "/home", search: { folder: b.id } })}
                              className="hover:text-foreground transition-colors cursor-pointer"
                            >
                              {b.name}
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Subfolders Grid */}
                {currentSubfolders.length > 0 && (
                  <div className="mb-6">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-sm font-medium text-muted-foreground">Folders</h2>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {currentSubfolders.map((folder: Folder) => {
                        const subCount = folders.filter((f) => f.parentId === folder.id).length
                        const docCount = drafts.filter((d) => d.folderId === folder.id).length
                        return (
                          <FolderCard
                            key={folder.id}
                            folder={folder}
                            subfolderCount={subCount}
                            docCount={docCount}
                            onOpen={() => navigate({ to: "/home", search: { folder: folder.id } })}
                            onRename={() => {
                              folderCrud.openRenameFolder(folder)
                            }}
                            onChangeColor={(color) => {
                              folderCrud.updateFolderMutation.mutate({ id: folder.id, input: { color } })
                            }}
                            onDelete={() => folderCrud.openDeleteFolder(folder.id)}
                            onDropDraft={(draftId, targetFolderId) => {
                              moveDraftsMutation.mutate({
                                draftIds: [draftId],
                                folderId: targetFolderId,
                              })
                            }}
                          />
                        )
                      })}
                    </div>
                  </div>
                )}

              {(isLoading || sortedDrafts.length > 0 || currentSubfolders.length > 0) && (
                <div className="mb-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm text-muted-foreground">
                      {selectionMode
                        ? `${selected.size} selected`
                        : currentFolderId
                        ? `Documents in "${currentFolder?.name || "Folder"}"`
                        : "All documents"}
                    </h2>
                    {selectionMode ? (
                      <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5 scrollbar-none">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={handleSelectAll}
                          disabled={visibleDrafts.length === 0 || visibleDrafts.every((d) => selected.has(d.id))}
                        >
                          Select all
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={handleDeselectAll}
                          disabled={selected.size === 0}
                        >
                          Deselect all
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs gap-1.5"
                          onClick={() => setMoveToFolderDraftIds([...selected])}
                          disabled={selected.size === 0}
                        >
                          <ArrowsLeftRightIcon className="size-3.5" />
                          Move ({selected.size})
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          className="text-xs"
                          onClick={() => setDeleteTargets([...selected])}
                          disabled={selected.size === 0}
                        >
                          <TrashIcon data-icon="inline-start" />
                          Delete ({selected.size})
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={handleExitSelection}
                        >
                          Done
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <div className="relative w-36 sm:w-48">
                          <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            value={documentSearch}
                            onChange={(event) => setDocumentSearch(event.target.value)}
                            placeholder="Search documents..."
                            aria-label="Search documents"
                            className="h-8.5 rounded-full border border-input bg-background pl-8 pr-7 text-xs shadow-none"
                          />
                          {documentSearch && (
                            <button
                              type="button"
                              onClick={() => setDocumentSearch("")}
                              aria-label="Clear document search"
                              className="absolute right-2 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground"
                            >
                              <XIcon className="size-3" />
                            </button>
                          )}
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger className="text-xs text-muted-foreground/60 hover:text-foreground flex items-center gap-1 transition-colors focus:outline-none">
                            {SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? "Most Recent"}
                            <CaretDownIcon className="size-3" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            {SORT_OPTIONS.map((option) => {
                              const Icon = option.icon
                              return (
                                <DropdownMenuItem
                                  key={option.value}
                                  onClick={() => setSortBy(option.value)}
                                  className="gap-2"
                                >
                                  <Icon className="size-3.5" />
                                  <span className={sortBy === option.value ? "font-medium" : ""}>
                                    {option.label}
                                  </span>
                                  {sortBy === option.value && (
                                    <span className="ml-auto text-primary text-xs">&#10003;</span>
                                  )}
                                </DropdownMenuItem>
                              )
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <div className="flex items-center gap-0.5 rounded-lg border border-border/50 p-0.5">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className={cn("rounded-md", documentView === "grid" && "bg-accent")}
                            aria-label="Grid view"
                            aria-pressed={documentView === "grid"}
                            onClick={() => setDocumentView("grid")}
                          >
                            <SquaresFourIcon className="size-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className={cn("rounded-md", documentView === "list" && "bg-accent")}
                            aria-label="List view"
                            aria-pressed={documentView === "list"}
                            onClick={() => setDocumentView("list")}
                          >
                            <ListIcon className="size-3.5" />
                          </Button>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={() => {
                            setSelectionMode(true)
                            setSelected(new Set())
                          }}
                        >
                          Select
                        </Button>
                      </div>
                    )}
                  </div>
                  {isLoading ? (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {Array.from({ length: 6 }).map((_, index) => <DraftCardSkeleton key={index} />)}
                    </div>
                  ) : visibleDrafts.length > 0 ? (
                    <div className={cn(
                      "gap-3",
                      documentView === "grid" ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "flex flex-col",
                    )}>
                      {visibleDrafts.map((draft) => {
                        const isSelected = selectionMode && selected.has(draft.id)
                        return (
                          <DraftCard
                            key={draft.id}
                            draft={draft}
                            isSelected={isSelected}
                            selectionMode={selectionMode}
                            viewMode={documentView}
                            onOpen={() => handleOpenDraft(draft.id)}
                            onToggleSelect={() => toggleSelect(draft.id)}
                            onRename={() => setRenameTarget({ id: draft.id, title: draft.title })}
                            onMoveToFolder={() => setMoveToFolderDraftIds([draft.id])}
                            onDuplicate={async () => {
                              try {
                                await duplicateDraft(draft.id)
                                toast.success("Document duplicated")
                                void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
                              } catch (err) {
                                logger.warn(`[home] duplicateDraft failed: ${err instanceof Error ? err.message : String(err)}`)
                                toast.error("Failed to duplicate document")
                              }
                            }}
                            onDelete={() => setDeleteTargets([draft.id])}
                          />
                        )
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground/60 italic py-2">
                      {documentSearch ? "No documents match your search" : "No documents in this folder yet"}
                    </p>
                  )}
                </div>
              )}
              <div className="mb-5">
                <h2 className="text-sm text-muted-foreground">Start with a pre-built template</h2>
              </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {templates.map((template) => {
                    const TplIcon = (template.icon && TEMPLATE_ICONS[template.icon]) || FileTextIcon
                    return (
                      <button type="button"
                        key={template.id}
                        onClick={() => handleNewDraft(template)}
                        className="flex items-start gap-3 p-4 rounded-xl bg-neutral-100/70 dark:bg-neutral-800/50 hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60 transition-colors text-left"
                      >
                        <TplIcon className="size-5 shrink-0 mt-0.5 text-muted-foreground" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium">{template.name}</div>
                          <div className="text-xs text-muted-foreground/60 mt-0.5 line-clamp-2">
                            {template.description}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {activeTab === "templates" && (
              <div className="pt-6 space-y-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm text-muted-foreground">Templates</h2>
                  <DropdownMenu>
                    <DropdownMenuTrigger className="text-xs text-muted-foreground/60 hover:text-foreground flex items-center gap-1 transition-colors focus:outline-none">
                      {marketSortLabels[marketSort]}
                      <CaretDownIcon className="size-3" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-36">
                      {marketSortOptions.map((option) => (
                        <DropdownMenuItem
                          key={option}
                          onClick={() => setMarketSort(option)}
                          className="text-xs"
                        >
                          {marketSortLabels[option]}
                          {marketSort === option && <span className="ml-auto text-primary text-xs">&#10003;</span>}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <form onSubmit={handleMarketSearch} className="flex items-center gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                    <Input
                      value={marketSearch}
                      onChange={(e) => setMarketSearch(e.target.value)}
                      placeholder="Search templates..."
                      className="h-8.5 pl-8 text-xs rounded-full border border-input bg-background shadow-none"
                    />
                    {marketSearch && (
                      <button
                        type="button"
                        onClick={handleClearSearch}
                        className="absolute right-2 top-1/2 -translate-y-1/2 size-5 flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <XIcon className="size-3" />
                      </button>
                    )}
                  </div>
                </form>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {categoryFilters.map((cat) => (
                    <button type="button"
                      key={cat}
                      onClick={() => setMarketCategory(cat)}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                        marketCategory === cat
                          ? "bg-foreground text-background"
                          : "bg-muted/50 text-muted-foreground hover:bg-muted/80"
                      }`}
                    >
                      {categoryLabels[cat] || cat}
                    </button>
                  ))}
                </div>

                {marketLoading && marketTemplates.length === 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <TemplateCardSkeleton key={i} />
                    ))}
                  </div>
                )}

                {marketError && (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <p className="text-sm text-muted-foreground">{marketError}</p>
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => fetchMarketTemplates(false)}>
                      Try again
                    </Button>
                  </div>
                )}

                {!marketLoading && !marketError && marketTemplates.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <SquaresFourIcon className="size-10 text-muted-foreground/30 mb-3" />
                    <p className="text-sm text-muted-foreground">
                      {marketSearch
                        ? "No templates match your search"
                        : "No templates in the marketplace yet"}
                    </p>
                    <p className="text-xs text-muted-foreground/50 mt-1">
                      {marketSearch
                        ? "Try different keywords or filters"
                        : "Be the first to publish one from the editor!"}
                    </p>
                  </div>
                )}

                {!marketLoading && marketTemplates.length > 0 && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {marketTemplates.map((t) => (
                        <TemplateCard
                          key={t.id}
                          template={t}
                          onUse={handleUseTemplate}
                          onPreview={handlePreviewTemplate}
                          onUpvote={handleUpvote}
                          showUpvote
                          isUpvoting={upvotingIds.has(t.id)}
                        />
                      ))}
                    </div>
                    {marketCursor && (
                      <div className="flex justify-center pt-2 pb-4">
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs rounded-full"
                          onClick={() => fetchMarketTemplates(true)}
                          disabled={marketLoading}
                        >
                          {marketLoading ? "Loading..." : "Load more"}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

          </div>
        </main>
        </Sheet>
      </div>

      <div className="md:hidden fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] right-6 z-40">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Create new"
            className="flex items-center gap-1.5 rounded-full h-11 px-4 shadow-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-all font-medium text-xs cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <PlusIcon weight="bold" className="size-4" />
            <span>New</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-48 mb-2">
            <DropdownMenuItem onClick={() => handleNewDraft()} className="gap-2 text-xs">
              <FileTextIcon className="size-4 text-muted-foreground" />
              New document
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                folderCrud.openCreateFolder(currentFolderId)
              }}
              className="gap-2 text-xs"
            >
              <FolderPlusIcon className="size-4 text-muted-foreground" />
              New folder
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                const input = fileInputRef.current
                if (input) {
                  input.accept = DEFAULT_ACCEPT
                  input.click()
                }
              }}
              className="gap-2 text-xs"
            >
              <UploadIcon className="size-4 text-muted-foreground" />
              Import file
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <TemplateDetailSheet
        template={selectedTemplate}
        open={detailOpen}
        onOpenChange={(open) => { setDetailOpen(open); if (!open) setSelectedTemplate(null) }}
        onUse={handleUseTemplate}
        onUpvote={handleUpvote}
        hasUpvoted={selectedTemplate?.hasUpvoted}
        isUpvoting={selectedTemplate ? upvotingIds.has(selectedTemplate.id) : false}
      />

      <Dialog open={!!deleteTargets} onOpenChange={(open) => { if (!open) setDeleteTargets(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {deleteTargets?.length === 1 ? "Delete document" : `Delete ${deleteTargets?.length ?? ""} documents`}
            </DialogTitle>
            <DialogDescription>
              {deleteTargets?.length === 1
                ? "Are you sure you want to delete this document? This action cannot be undone."
                : `Are you sure you want to delete these ${deleteTargets?.length} documents? This action cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTargets(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={isDeleting}
              onClick={() => deleteTargets && handleDeleteDrafts(deleteTargets)}
            >
              <TrashIcon data-icon="inline-start" />
              {isDeleting ? "Deleting…" : deleteTargets?.length === 1 ? "Delete" : `Delete (${deleteTargets?.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renameTarget} onOpenChange={(open) => { if (!open) setRenameTarget(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Rename document</DialogTitle>
            <DialogDescription>
              Enter a new name for this document.
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 pb-4">
            <Input
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              placeholder="Document title"
              className="w-full"
              onKeyDown={(e) => {
                if (e.key === "Enter" && renameTarget) {
                  handleRenameDraft(renameTarget.id, renameTitle)
                }
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => renameTarget && handleRenameDraft(renameTarget.id, renameTitle)}
            >
              <PencilIcon data-icon="inline-start" />
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentImportReviewDialog
        open={pdfImport !== null}
        file={pdfImport?.file as File}
        result={pdfImport?.result as DocumentImportResult}
        limits={getPdfImportLimits(user?.plan)}
        onCancel={() => {
          if (pdfImport) releaseImportPreviews(pdfImport.result.items)
          setPdfImport(null)
        }}
        cloudOcrPages={pdfImport?.result.source === "pdf" ? pdfImport.result.pages.filter((page) => page.engine === "failed").map((page) => page.number) : []}
        onCloudOcr={Boolean(user && user.plan !== "anonymous") ? requestCloudOcr : undefined}
        onNewDraft={async (items, options) => {
          const source = pdfImport
          if (!source) throw new Error("Import session expired. Please select the file again.")
          const content = importModelToPlateValue(items, options)
          if (content.length === 0) throw new Error("The selected content could not be converted into Plate content")
          const newId = genDraftId()
          let savedDraftId = newId
          const now = toIsoTimestamp()
          const doc: UnderleafDocument = {
            version: 2,
            schemaRevision: 2,
            id: newId,
            title: source.result.title,
            content: content as any,
            folderId: currentFolderId ?? null,
            variables: [],
            publishing: {},
            createdAt: now,
            updatedAt: now,
          }
          const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
          savedDraftId = saved.filePath ?? newId
          try {
            await materializeImportedPlateImages(content, newId)
            if (isDesktop()) {
              await saveLocalDocumentV2(
                { ...doc, content: content as any, updatedAt: toIsoTimestamp() },
                { filePath: savedDraftId },
              )
            } else {
              await saveDocumentV2({ ...doc, content: content as any, updatedAt: toIsoTimestamp() }, { clientVersion: saved.version })
            }
            void queryClient.invalidateQueries({ queryKey: ["draft-metas"] })
          } catch (err) {
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "pdfImport" })
            if (isDesktop()) {
              await deleteLocalDocumentV2(savedDraftId).catch(() => {})
            } else {
              await deleteDrafts([newId]).catch(() => {})
            }
            throw err
          } finally {
            releaseImportPreviews(source.result.items)
          }
          setPdfImport(null)
          try {
            await navigate({ to: "/new", search: { draft: savedDraftId } })
            toast.success(`Imported "${source.result.title}"`)
          } catch (err) {
            // The document is saved; only opening it failed.
            captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "pdfImport" })
            toast.error("The document was created, but opening it failed. Find it in your documents list.")
          }
        }}
      />

      {/* Move To Folder Dialog */}
      <MoveToFolderDialog
        open={moveToFolderDraftIds !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMoveToFolderDraftIds(null)
            setSelected(new Set())
            setSelectionMode(false)
          }
        }}
        draftIds={moveToFolderDraftIds ?? []}
        currentFolderId={
          moveToFolderDraftIds?.length === 1
            ? drafts.find((d) => d.id === moveToFolderDraftIds[0])?.folderId ?? currentFolderId
            : currentFolderId
        }
        documentTitle={
          moveToFolderDraftIds?.length === 1
            ? drafts.find((d) => d.id === moveToFolderDraftIds[0])?.title
            : undefined
        }
      />

      <FolderCrudDialogs controller={folderCrud} />
    </div>
  )
}
