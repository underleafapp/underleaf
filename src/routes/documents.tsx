import { createFileRoute, useNavigate, redirect } from "@tanstack/react-router"
import { useState, useEffect, useCallback, useRef } from "react"
import {
  Plus,
  FileText,
  Search,
  Upload,
  Trash2,
  Book,
  Code2,
  FilePenLine,
  LayoutTemplate,
  Sun,
  Moon,
  Monitor,
  LogIn,
  ChevronDown,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/auth"
import {
  loadDraftMetas,
  deleteDraft,
  type DraftMeta,
} from "@/lib/draft-storage"
import { cn } from "@/lib/utils"
import { genDraftId } from "@/lib/utils"
import { getStorage, importFromUnderleafFile } from "@/lib/storage-adapter"
import { createDefaultBlocks, getTemplate, getBuiltInTemplates } from "@/lib/template-registry"
import { defaultPdfOptions } from "@/lib/api"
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

import { isTauri } from "@/lib/is-tauri"
import { extractTextFromPdf } from "@/lib/pdf-extract"
import { extractDocx } from "@/lib/docx-extract"
import { validatePdfFile, validateDocxFile, isImageFile } from "@/lib/validation"
import { isCodeFile, EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { Analytics } from "@/lib/analytics"
import { useTheme } from "@/lib/theme-provider"
import type { Block } from "@/types/block"
import type { TemplateDefinition } from "@/types/template"

export const Route = createFileRoute("/documents")({
  beforeLoad: () => {
    if (isTauri()) {
      throw redirect({ to: "/new", search: { draft: undefined } })
    }
  },
  component: DocumentsPage,
})

function formatTimeAgo(dateInput: Date | string | number): string {
  const date = new Date(dateInput)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffSec = Math.floor(diffMs / 1000)

  if (diffSec < 45) return "just now"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d ago`
  const diffWeek = Math.floor(diffDay / 7)
  if (diffWeek < 4) return `${diffWeek}w ago`
  const diffMonth = Math.floor(diffDay / 30)
  if (diffMonth < 12) return `${diffMonth}mo ago`
  return `${Math.floor(diffDay / 365)}y ago`
}

const CATEGORY_ICONS: Record<string, typeof Book> = {
  blank: FilePenLine,
  academic: Book,
  report: FileText,
  technical: Code2,
}

function DocumentsPage() {
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const [drafts, setDrafts] = useState<DraftMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [sidebarSearch, setSidebarSearch] = useState("")
  const [dragOver, setDragOver] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)

  const loadDrafts = useCallback(async () => {
    try {
      const metas = await loadDraftMetas()
      setDrafts(metas)
    } catch {
      toast.error("Failed to load drafts")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadDrafts()
  }, [loadDrafts])

  const handleNewDraft = useCallback(
    async (template?: string | TemplateDefinition) => {
      const def =
        !template
          ? getTemplate("blank")
          : typeof template === "object"
            ? template
            : getTemplate(template)
      const tid = typeof template === "object" ? template.id : template || "blank"
      const newId = genDraftId()
      const storage = getStorage()
      const defaultBlocks = createDefaultBlocks(def)
      const mergedOptions = def.pdfDefaults
        ? { ...defaultPdfOptions, ...def.pdfDefaults }
        : defaultPdfOptions

      await storage.save(newId, def.name, mergedOptions, defaultBlocks, null, tid, undefined)
      Analytics.draftCreated(tid)
      navigate({ to: "/new", search: { draft: newId } })
    },
    [navigate],
  )

  const handleOpenDraft = useCallback(
    (id: string) => {
      navigate({ to: "/new", search: { draft: id } })
    },
    [navigate],
  )

  const handleDeleteDraft = useCallback(
    async (id: string) => {
      try {
        await deleteDraft(id)
        Analytics.draftDeleted()
        setDrafts((prev) => prev.filter((d) => d.id !== id))
        toast.success("Document deleted")
      } catch {
        toast.error("Failed to delete document")
      }
      setDeleteTarget(null)
    },
    [],
  )

  const handleFileImport = useCallback(
    async (file: File) => {
      if (file.name.endsWith(".underleaf")) {
        const result = await importFromUnderleafFile(file)
        if ("error" in result) {
          toast.error(result.error)
          return
        }
        const newId = genDraftId()
        const storage = getStorage()
        await storage.save(
          newId,
          result.title,
          result.pdfOptions,
          result.blocks,
          null,
          result.template,
          undefined,
        )
        Analytics.fileImported("underleaf", result.blocks.length)
        toast.success(`Imported "${result.title}"`)
        navigate({ to: "/new", search: { draft: newId } })
        return
      }

      if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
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
              heading:
                page.pageNumber === 1 && result.title
                  ? result.title
                  : `Page ${page.pageNumber}`,
              content: page.text,
              level: 1,
            },
          }))
          const newId = genDraftId()
          const storage = getStorage()
          await storage.save(newId, result.title, defaultPdfOptions, newBlocks, null, undefined, undefined)
          Analytics.fileImported("pdf", newBlocks.length)
          toast.success(`Imported "${result.title}"`)
          navigate({ to: "/new", search: { draft: newId } })
        } catch (err: any) {
          toast.dismiss(loadingToast)
          toast.error(err?.message || "Failed to import PDF")
        }
        return
      }

      if (file.name.endsWith(".docx")) {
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
          const newBlocks: Block[] = result.sections.map((section) => ({
            id: crypto.randomUUID(),
            type: "section" as const,
            name: section.heading || "Section",
            data: {
              heading: section.heading,
              content: section.content,
              level: 1,
            },
          }))
          const newId = genDraftId()
          const storage = getStorage()
          await storage.save(newId, result.title, defaultPdfOptions, newBlocks, null, undefined, undefined)
          Analytics.fileImported("docx", newBlocks.length)
          toast.success(`Imported "${result.title}"`)
          navigate({ to: "/new", search: { draft: newId } })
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
        const id = crypto.randomUUID()
        const block: Block = {
          id,
          type: "code",
          data: { language, code },
          name: file.name.replace(/\.[^.]+$/, ""),
        }
        const newId = genDraftId()
        const storage = getStorage()
        await storage.save(newId, file.name.replace(/\.[^.]+$/, ""), defaultPdfOptions, [block], id, undefined, undefined)
        Analytics.fileImported("code", 1)
        toast.success(`Imported code from "${file.name}"`)
        navigate({ to: "/new", search: { draft: newId } })
        return
      }

      if (isImageFile(file)) {
        const id = crypto.randomUUID()
        const preview = URL.createObjectURL(file)
        const block: Block = {
          id,
          type: "image",
          data: { file, preview, caption: "", width: "100%" },
          name: file.name.replace(/\.[^.]+$/, ""),
        }
        const newId = genDraftId()
        const storage = getStorage()
        await storage.save(newId, file.name.replace(/\.[^.]+$/, ""), defaultPdfOptions, [block], id, undefined, undefined)
        Analytics.fileImported("image", 1)
        toast.success(`Imported image "${file.name}"`)
        navigate({ to: "/new", search: { draft: newId } })
        return
      }

      toast.error("Unsupported file type. Accepted: .underleaf, .pdf, .docx, code files, and images.")
    },
    [navigate],
  )

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current++
    if (e.dataTransfer.types.includes("Files")) {
      setDragOver(true)
    }
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current--
    if (dragCounterRef.current === 0) {
      setDragOver(false)
    }
  }, [])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDragOver(false)
      dragCounterRef.current = 0

      const files = Array.from(e.dataTransfer.files)
      if (files.length === 0) return

      if (files.length > 1) {
        toast.error("Please import one file at a time")
        return
      }

      await handleFileImport(files[0])
    },
    [handleFileImport],
  )

  const handleFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (!files || files.length === 0) return
      await handleFileImport(files[0])
      e.target.value = ""
    },
    [handleFileImport],
  )

  const templates = getBuiltInTemplates()

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <Card className="border-2 border-dashed border-primary/50 p-12 text-center shadow-lg">
            <Upload className="size-10 mx-auto text-primary mb-3" />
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
        <aside className="hidden md:flex flex-col shrink-0 w-80 bg-muted dark:bg-card">
          <div className="flex items-center gap-2 px-4 h-12 shrink-0 border-b border-border/40">
            <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
            <span className="text-sm font-medium tracking-tight">Underleaf</span>
          </div>

          <div className="px-3 pt-3 pb-2 shrink-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search drafts..."
                className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 px-2 pt-1">
            {loading ? (
              <div className="space-y-2 px-3 pt-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                    <Skeleton className="size-8 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-1.5 min-w-0">
                      <Skeleton className="h-3 w-3/4" />
                      <Skeleton className="h-2.5 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              (sidebarSearch
                ? drafts.filter((d) =>
                    d.title.toLowerCase().includes(sidebarSearch.toLowerCase())
                  )
                : drafts
              ).map((draft) => (
                <div
                  key={draft.id}
                  onClick={() => handleOpenDraft(draft.id)}
                  className="group flex items-center gap-3 px-5 py-3 rounded-lg transition-colors cursor-pointer text-left hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{draft.title}</p>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground/70">
                      <span>{draft.blockCount} block{draft.blockCount !== 1 ? "s" : ""}</span>
                      <span>&middot;</span>
                      <span>{formatTimeAgo(draft.updatedAt)}</span>
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setDeleteTarget(draft.id)
                    }}
                    className="size-6 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all shrink-0"
                    title="Delete draft"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="shrink-0 border-t border-border/40 p-3">
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="w-full flex items-center gap-3 px-1 py-1.5 rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors group text-left">
                  <Avatar className="size-8 shrink-0">
                    {user.avatar_url ? (
                      <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                    ) : (
                      <AvatarFallback className="text-xs">
                        {(user.name ?? user.email).charAt(0).toUpperCase()}
                      </AvatarFallback>
                    )}
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{user.name ?? "User"}</p>
                    <p className="text-xs text-muted-foreground/70 truncate">{user.email}</p>
                  </div>
                  <ChevronDown className="size-4 text-muted-foreground/40 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="right" className="w-48">
                  <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
                  {([
                    { value: "light", label: "Light", icon: Sun },
                    { value: "dark", label: "Dark", icon: Moon },
                    { value: "system", label: "System", icon: Monitor },
                  ] as const).map(({ value, label, icon: Icon }) => (
                    <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2">
                      <Icon className={cn("size-4", theme === value && "text-primary")} />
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
                    className="gap-2 text-destructive focus:text-destructive"
                  >
                    <LogIn className="size-4 rotate-180" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs w-full"
                onClick={() => (window.location.href = "/api/auth/google")}
              >
                <LogIn className="size-3.5" />
                Sign in
              </Button>
            )}
          </div>
        </aside>

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-2xl mb-3 mr-3 mt-3">
          <div className="flex items-center justify-between px-6 py-3 shrink-0 border-b border-border/50">
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Documents</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {drafts.length > 0
                  ? `${drafts.length} document${drafts.length !== 1 ? "s" : ""}`
                  : "Create or import a document to get started"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1 text-xs rounded-full h-8.5"
                  >
                    Import
                    <ChevronDown className="size-3" />
                  </Button>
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
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                size="sm"
                className="gap-1.5 text-xs rounded-full h-8.5"
                onClick={() => handleNewDraft()}
              >
                <Plus className="size-3.5" />
                New document
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-6 pb-6">
            <div className="pt-6">
              {drafts.length > 0 && (
                <div className="mb-6">
                  <div className="mb-3">
                    <h2 className="text-sm text-muted-foreground">Recent documents</h2>
                  </div>
                  <div className="divide-y divide-border/40">
                    {[...drafts]
                      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
                      .slice(0, 3)
                      .map((draft) => (
                        <button
                          key={draft.id}
                          onClick={() => handleOpenDraft(draft.id)}
                          className="flex w-full items-center gap-3 px-4 py-2.5 rounded-lg text-left transition-colors hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{draft.title}</div>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground/60">
                              <span>{draft.blockCount} block{draft.blockCount !== 1 ? "s" : ""}</span>
                              <span>&middot;</span>
                              <span>{formatTimeAgo(draft.updatedAt)}</span>
                            </div>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              )}
              <div className="mb-5">
                <h2 className="text-sm text-muted-foreground">Start with a pre-built template</h2>
              </div>
              <div className="divide-y divide-border/40">
                {templates.map((template) => (
                  <button
                    key={template.id}
                    onClick={() => handleNewDraft(template)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 rounded-lg text-left transition-colors hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{template.name}</div>
                      <div className="text-xs text-muted-foreground/60 truncate">
                        {template.description}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete document</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this document? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteTarget && handleDeleteDraft(deleteTarget)}
            >
              <Trash2 data-icon="inline-start" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
