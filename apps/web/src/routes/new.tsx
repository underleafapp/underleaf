import { createFileRoute } from "@tanstack/react-router"
import { useState, useCallback } from "react"
import { useDraft } from "@/lib/use-draft"
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { Plus, Loader2, Settings2, Download, Sun, Moon, Monitor, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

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
import { useTheme } from "@/lib/theme-provider"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import type { Block, BlockType } from "@/types/block"
import { SortableBlock } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { useCompile } from "@/lib/use-compile"
import { toast } from "sonner"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => ({
    draft: typeof search.draft === "string" ? search.draft : (undefined as string | undefined),
  }),
  component: NewAssignment,
})

function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "cover":
      return { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "" }
    case "section":
      return { heading: "", content: "" }
    case "code":
      return { language: "python", code: "", caption: "" }
    case "image":
      return { file: null, preview: "", caption: "", width: "100%" }
    case "problem":
      return { number: 1, question: "", solution: "" }
    case "table":
      return { caption: "", headers: [""], rows: [[""]], showHeader: true }
  }
}

function NewAssignment() {
  const { draft: requestedDraftId } = Route.useSearch()
  const { isLoaded, blocks, setBlocks, selectedId, setSelectedId, title, setTitle, pdfOptions, setPdfOptions, recentDrafts, switchDraft, createNewDraft } = useDraft(requestedDraftId)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const compile = useCompile()

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setBlocks((prev) => {
      const oldIndex = prev.findIndex((b) => b.id === active.id)
      const newIndex = prev.findIndex((b) => b.id === over.id)
      const result = [...prev]
      const [removed] = result.splice(oldIndex, 1)
      result.splice(newIndex, 0, removed)
      return result
    })
  }, [])

  const updateBlock = useCallback((id: string, data: Partial<Block["data"]>) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, data: { ...b.data, ...data } } : b))
    )
  }, [])

  const removeBlock = useCallback((id: string) => {
    setSelectedId((prev) => prev === id ? null : prev)
    setBlocks((prev) => prev.filter((b) => b.id !== id))
  }, [])

  const addBlock = useCallback((type: BlockType) => {
    const id = crypto.randomUUID()
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type) }])
    setSelectedId(id)
  }, [])

  const compilePdf = useCallback(async () => {
    setError(null)
    const pdfBytes = await compile.mutateAsync({ title, blocks, pdfOptions })
    const blob = new Blob([pdfBytes], { type: "application/pdf" })
    const url = URL.createObjectURL(blob)
    setPdfUrl(url)
    return url
  }, [title, blocks, pdfOptions, compile])

  const handleCompile = useCallback(async () => {
    try {
      await compilePdf()
      toast.success("PDF generated")
    } catch (err: any) {
      const message = err?.message || "Compilation failed"
      setError(message)
      toast.error("Compilation failed")
    }
  }, [compilePdf])

  const handleCompileAndDownload = useCallback(async () => {
    try {
      const url = await compilePdf()
      const a = document.createElement("a")
      a.href = url
      a.download = `${title.replace(/\s+/g, "_")}.pdf`
      a.click()
      toast.success("PDF downloaded")
    } catch (err: any) {
      const message = err?.message || "Compilation failed"
      setError(message)
      toast.error("Compilation failed")
    }
  }, [compilePdf, title])

  const { theme, setTheme } = useTheme()

  const themeIcons = { light: Sun, dark: Moon, system: Monitor } as const
  const themeNext: Record<string, "light" | "dark" | "system"> = { light: "dark", dark: "system", system: "light" }
  const ThemeIcon = themeIcons[theme]

  function ThemeToggle() {
    return (
      <button
        onClick={() => setTheme(themeNext[theme])}
        className="inline-flex size-7 items-center justify-center rounded-[min(var(--radius-md),12px)] border border-border bg-background hover:bg-muted hover:text-foreground transition-colors shrink-0"
        title={`${theme} mode`}
      >
        <ThemeIcon className="size-4" />
      </button>
    )
  }

  const selected = isLoaded ? blocks.find((b) => b.id === selectedId) : null

  if (!isLoaded) {
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    )
  }

  return (
    <div className="flex h-screen">
      <aside className="w-[320px] border-r flex flex-col">
        <div className="p-4 border-b min-h-[68px] flex items-center">
          <p className="text-xs text-muted-foreground">
            {blocks.length} block{blocks.length !== 1 ? "s" : ""} &middot; drag to reorder
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              {blocks.map((block) => (
                <SortableBlock
                  key={block.id}
                  block={block}
                  isSelected={block.id === selectedId}
                  onSelect={() => setSelectedId(block.id)}
                  onRemove={() => removeBlock(block.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>

        <div className="p-3 border-t flex gap-2 flex-wrap">
          {(["cover", "section", "code", "image", "problem", "table"] as const).map((type) => (
            <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
              <Plus data-icon="inline-start" />
              {type.charAt(0).toUpperCase() + type.slice(1)}
            </Button>
          ))}
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="p-4 border-b flex items-center justify-between gap-4 min-h-[68px]">
          <div className="flex items-center gap-1 min-w-0">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="text-lg font-semibold border-none bg-transparent h-auto p-0 shadow-none focus-visible:ring-0 min-w-0 flex-1"
            />
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
                <ChevronDown className="size-4 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {recentDrafts.map((d) => (
                  <DropdownMenuItem key={d.id} onClick={() => switchDraft(d.id)}>
                    <span className="truncate max-w-[200px]">{d.title}</span>
                    <span className="ml-auto text-xs text-muted-foreground shrink-0">{d.blockCount}</span>
                  </DropdownMenuItem>
                ))}
                {recentDrafts.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem onClick={createNewDraft}>
                  New draft
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Sheet>
              <SheetTrigger render={<Button variant="outline" size="icon-sm" />}>
                <Settings2 className="size-4" />
              </SheetTrigger>
              <SheetContent side="right" className="w-80">
                <SheetHeader>
                  <SheetTitle>PDF Settings</SheetTitle>
                  <SheetDescription>
                    Configure page layout and formatting options
                  </SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-4 p-4 pt-0">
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
                    <Label htmlFor="header-footer">Headers &amp; Footers</Label>
                    <button
                      id="header-footer"
                      role="switch"
                      aria-checked={pdfOptions.headerFooter}
                      onClick={() => setPdfOptions((p) => ({ ...p, headerFooter: !p.headerFooter }))}
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                        pdfOptions.headerFooter ? "bg-primary" : "bg-input"
                      )}
                    >
                      <span
                        className={cn(
                          "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                          pdfOptions.headerFooter ? "translate-x-4" : "translate-x-0"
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
                    <Label htmlFor="figure-labels">Figure Labels</Label>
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
                      <Label htmlFor="figure-prefix">Label Prefix</Label>
                      <Input
                        id="figure-prefix"
                        value={pdfOptions.figureLabelPrefix}
                        onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
                        className="w-24 text-xs"
                      />
                    </div>
                  )}
                  <Separator />
                  <div className="flex items-center justify-between">
                    <Label htmlFor="page-offset">Page Number Offset</Label>
                    <Input
                      id="page-offset"
                      type="number"
                      min={0}
                      value={pdfOptions.pageNumberOffset}
                      onChange={(e) => setPdfOptions((p) => ({ ...p, pageNumberOffset: parseInt(e.target.value) || 0 }))}
                      className="w-20 text-right"
                    />
                  </div>
                </div>
              </SheetContent>
            </Sheet>
            <Button onClick={handleCompile} disabled={compile.isPending} className="font-medium">
              {compile.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {compile.isPending ? "Compiling..." : "Compile"}
            </Button>
            <Button variant="outline" onClick={handleCompileAndDownload} disabled={compile.isPending}>
              <Download className="size-4" />
              {compile.isPending ? "Compiling..." : "Download PDF"}
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          {selected ? (
            <BlockEditor block={selected} onUpdate={updateBlock} />
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Select a block to edit
            </div>
          )}
        </div>
      </main>

      <aside className="w-[520px] border-l flex flex-col">
        <div className="p-4 border-b min-h-[68px] flex items-center">
          <p className="text-xs text-muted-foreground">Preview</p>
        </div>
        <PdfPreview
          pdfUrl={pdfUrl}
          isCompiling={compile.isPending}
          error={error}
          onCompile={handleCompile}
        />
      </aside>

    </div>
  )
}
