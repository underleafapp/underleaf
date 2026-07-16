import { createFileRoute } from "@tanstack/react-router"
import { useState, useCallback } from "react"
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
import { Plus, Loader2, Settings2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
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
import type { Block, BlockType } from "@/types/block"
import { SortableBlock } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"
import { useCompile, useCompileStatus } from "@/lib/use-compile"
import { defaultPdfOptions, type PdfOptions } from "@/lib/api"
import { toast } from "sonner"

export const Route = createFileRoute("/new")({
  component: NewAssignment,
})

const defaultBlocks: Block[] = [
  {
    id: "1",
    type: "cover",
    data: { title: "", author: "", subject: "", date: new Date().toISOString().split("T")[0], college: "" },
  },
  {
    id: "2",
    type: "section",
    data: { heading: "Problem Statement", content: "" },
  },
  {
    id: "3",
    type: "code",
    data: { language: "python", code: "", caption: "" },
  },
  {
    id: "4",
    type: "section",
    data: { heading: "Output", content: "" },
  },
  {
    id: "5",
    type: "problem",
    data: { number: 1, question: "", solution: "" },
  },
]

function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "cover":
      return { title: "", author: "", subject: "", date: "", college: "" }
    case "section":
      return { heading: "", content: "" }
    case "code":
      return { language: "python", code: "", caption: "" }
    case "image":
      return { file: null, preview: "", caption: "" }
    case "problem":
      return { number: 1, question: "", solution: "" }
    case "table":
      return { caption: "", headers: [""], rows: [[""]], showHeader: true }
  }
}

function NewAssignment() {
  const [blocks, setBlocks] = useState<Block[]>(defaultBlocks)
  const [selectedId, setSelectedId] = useState<string>(blocks[0]?.id)
  const [title, setTitle] = useState("Untitled Assignment")
  const [compileId, setCompileId] = useState<string | null>(null)
  const [pdfOptions, setPdfOptions] = useState<PdfOptions>(defaultPdfOptions)

  const compile = useCompile()
  const status = useCompileStatus(compileId)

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
    setBlocks((prev) => prev.filter((b) => b.id !== id))
    setSelectedId((prev) => (prev === id ? blocks[0]?.id ?? "" : prev))
  }, [blocks])

  const addBlock = useCallback((type: BlockType) => {
    const id = crypto.randomUUID()
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type) }])
    setSelectedId(id)
  }, [])

  const handleGenerate = useCallback(async () => {
    try {
      const result = await compile.mutateAsync({ title, blocks, pdfOptions })
      setCompileId(result.id)
      toast.success("Compilation started")
    } catch {
      toast.error("Failed to start compilation")
    }
  }, [title, blocks, pdfOptions, compile])

  const isDone = status.data?.status === "done"
  const isError = status.data?.status === "error"

  const selected = blocks.find((b) => b.id === selectedId)

  return (
    <div className="flex h-screen">
      <aside className="w-[320px] border-r flex flex-col">
        <div className="p-4 border-b">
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
        <header className="p-4 border-b flex items-center justify-between gap-4">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="text-lg font-semibold border-none bg-transparent h-auto p-0 shadow-none focus-visible:ring-0"
          />
          <div className="flex items-center gap-2">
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
            <Button onClick={handleGenerate} disabled={compile.isPending}>
              {compile.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {compile.isPending ? "Submitting..." : "Generate PDF"}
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

      <Dialog open={!!compileId} onOpenChange={(open) => { if (!open) setCompileId(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {isDone ? "PDF Generated" : isError ? "Compilation Failed" : "Compiling..."}
            </DialogTitle>
            <DialogDescription>
              {status.isLoading && "Submitting your assignment..."}
              {status.data?.status === "queued" && `Waiting in queue (position: ${status.data.position ?? "..."})`}
              {status.data?.status === "processing" && "Compiling LaTeX..."}
              {isDone && "Your PDF is ready to download."}
              {isError && `Error: ${status.data?.error}`}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-center py-4">
            {status.data?.status === "done" ? (
              <Badge variant="outline" className="text-green-600 border-green-300">Complete</Badge>
            ) : status.data?.status === "error" ? (
              <Badge variant="outline" className="text-destructive border-destructive">Failed</Badge>
            ) : (
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            )}
          </div>

          <div className="flex justify-end gap-2">
            {isDone && status.data?.pdfUrl && (
              <a href={status.data.pdfUrl} download>
                <Button>Download PDF</Button>
              </a>
            )}
            <Button variant="outline" onClick={() => setCompileId(null)}>
              {isDone || isError ? "Close" : "Cancel"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
