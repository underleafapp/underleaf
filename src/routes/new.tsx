import { createFileRoute } from "@tanstack/react-router"
import { useState, useCallback, useEffect, type ReactNode } from "react"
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
import { Plus, Loader2, Settings2, Download, Sun, Moon, Monitor, ChevronDown, List, FileText, Play, Undo2, Redo2, History, Clock } from "lucide-react"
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
import type { Block, BlockType, GroupBlockData } from "@/types/block"
import { SortableBlock } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { AgentChat } from "@/components/agent-chat"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useCompile } from "@/lib/use-compile"
import { toast } from "sonner"
import { getTypstSource } from "@/lib/api"
import { saveVersionSnapshot } from "@/lib/draft-storage"
import { SourceView } from "@/components/source-view"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
import { validateBlocks, validatePdfOptions } from "@/lib/validation"
import { CompileError } from "@/lib/typst"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => ({
    draft: typeof search.draft === "string" ? search.draft : (undefined as string | undefined),
  }),
  component: NewAssignment,
})

function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "cover":
      return { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] }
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
    case "toc":
      return { title: "Table of Contents" }
    case "appendix":
      return { title: "", content: "" }
    case "hr":
      return {}
    case "pagebreak":
      return {}
    case "math":
      return { equation: "", isBlock: true, caption: "" }
    case "mermaid":
      return { code: "", caption: "", svg: "", width: "100%" }
    case "chart":
      return { chartType: "bar", title: "", labels: ["A", "B", "C"], datasets: [{ label: "Dataset", data: [1, 2, 3] }], caption: "" }
    case "group":
      return { title: "", blocks: [] }
  }
}

function NewAssignment() {
  const { draft: requestedDraftId } = Route.useSearch()
  const { isLoaded, draftId, blocks, setBlocks, selectedId, setSelectedId, title, setTitle, pdfOptions, setPdfOptions, template, recentDrafts, switchDraft, createNewDraft, undo, redo, canUndo, canRedo, pushUndo, saveNow, versions, loadVersions, restoreVersion } = useDraft(requestedDraftId)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [checkedBlocks, setCheckedBlocks] = useState<Set<string>>(new Set())
  const [selectionMode, setSelectionMode] = useState(false)
  const currentSourceCode = getTypstSource(title, blocks, pdfOptions)

  const compile = useCompile()

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault()
        createNewDraft()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [createNewDraft])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    pushUndo()
    setBlocks((prev) => {
      const oldIndex = prev.findIndex((b) => b.id === active.id)
      const newIndex = prev.findIndex((b) => b.id === over.id)
      const result = [...prev]
      const [removed] = result.splice(oldIndex, 1)
      result.splice(newIndex, 0, removed)
      return result
    })
  }, [pushUndo])

  const updateBlock = useCallback((id: string, data: Partial<Block["data"]>) => {
    setBlocks((prev) => updateBlockRecursive(prev, id, data))
  }, [])

  const updateBlockRecursive = useCallback((blocks: Block[], id: string, data: Partial<Block["data"]>): Block[] => {
    return blocks.map((b) => {
      if (b.id === id) return { ...b, data: { ...b.data, ...data } as Block["data"] }
      if (b.type === "group") {
        const g = b.data as GroupBlockData
        return { ...b, data: { ...g, blocks: updateBlockRecursive(g.blocks || [], id, data) } }
      }
      return b
    })
  }, [])

  const removeBlock = useCallback((id: string) => {
    pushUndo()
    setSelectedId((prev) => prev === id ? null : prev)
    setCheckedBlocks((prev) => { const next = new Set(prev); next.delete(id); return next })
    setBlocks((prev) => removeBlockRecursive(prev, id))
  }, [pushUndo])

  const removeBlockRecursive = useCallback((blocks: Block[], id: string): Block[] => {
    return blocks.reduce<Block[]>((acc, b) => {
      if (b.id === id) return acc
      if (b.type === "group") {
        const g = b.data as GroupBlockData
        acc.push({ ...b, data: { ...g, blocks: removeBlockRecursive(g.blocks || [], id) } })
        return acc
      }
      acc.push(b)
      return acc
    }, [])
  }, [])

  const addBlock = useCallback((type: BlockType) => {
    pushUndo()
    const id = crypto.randomUUID()
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type) }])
    setSelectedId(id)
  }, [pushUndo])

  const toggleExpand = useCallback((id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleCheck = useCallback((id: string) => {
    setCheckedBlocks((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const groupSelected = useCallback(() => {
    const checked = [...checkedBlocks].filter((id) => {
      const b = blocks.find((x) => x.id === id)
      return b && b.type !== "group"
    })
    if (checked.length < 2) return
    const selected = blocks.filter((b) => checked.includes(b.id))
    const remaining = blocks.filter((b) => !checked.includes(b.id))
    const groupId = crypto.randomUUID()
    const group: Block = {
      id: groupId,
      type: "group",
      data: { title: "", blocks: selected },
    }
    setBlocks([...remaining, group])
    setCheckedBlocks(new Set())
    setExpandedGroups((prev) => new Set(prev).add(groupId))
    setSelectedId(groupId)
  }, [blocks, checkedBlocks])

  const ungroupBlock = useCallback((id: string) => {
    setBlocks((prev) => {
      return prev.flatMap((b) => {
        if (b.id !== id) return [b]
        if (b.type !== "group") return [b]
        const g = b.data as GroupBlockData
        return g.blocks || []
      })
    })
    setCheckedBlocks((prev) => { const next = new Set(prev); next.delete(id); return next })
  }, [])

  const validateBlocksFn = useCallback(() => {
    return validateBlocks(blocks, pdfOptions.enforceMandatory)
  }, [blocks, pdfOptions.enforceMandatory])

  const compilePdf = useCallback(async () => {
    setError(null)
    const pdfBytes = await compile.mutateAsync({ title, blocks, pdfOptions })
    const blob = new Blob([pdfBytes], { type: "application/pdf" })
    const url = URL.createObjectURL(blob)
    setPdfUrl(url)
    saveVersionSnapshot(draftId, title, blocks, selectedId, pdfOptions)
    return url
  }, [title, blocks, pdfOptions, compile, draftId, selectedId])

  const handleCompile = useCallback(async () => {
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data. Check the highlighted blocks.")
      return
    }
    const pdfErrors = validatePdfOptions(pdfOptions)
    if (Object.keys(pdfErrors).length > 0) {
      toast.error(`PDF settings error: ${Object.values(pdfErrors)[0]}`)
      return
    }
    if (!title.trim()) {
      toast.error("Assignment title is required")
      return
    }
    try {
      await compilePdf()
      toast.success("PDF generated")
    } catch (err: any) {
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined
      setError(details || message)
      toast.error(message)
    }
  }, [compilePdf, validateBlocksFn, pdfOptions, title])

  const handleCompileAndDownload = useCallback(async () => {
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data")
      return
    }
    const pdfErrors = validatePdfOptions(pdfOptions)
    if (Object.keys(pdfErrors).length > 0) {
      toast.error(`PDF settings error: ${Object.values(pdfErrors)[0]}`)
      return
    }
    if (!title.trim()) {
      toast.error("Assignment title is required")
      return
    }
    try {
      const url = await compilePdf()
      const a = document.createElement("a")
      a.href = url
      a.download = `${title.replace(/\s+/g, "_")}.pdf`
      a.click()
      toast.success("PDF downloaded")
    } catch (err: any) {
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined
      setError(details || message)
      toast.error(message)
    }
  }, [compilePdf, title, validateBlocksFn, pdfOptions])

  const { theme, setTheme } = useTheme()

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement

      if (!e.ctrlKey && !e.metaKey) return

      switch (e.key.toLowerCase()) {
        case "s":
          e.preventDefault()
          saveNow()
          break
        case "enter":
          e.preventDefault()
          handleCompile()
          break
        case "z":
          if (!isInput) {
            e.preventDefault()
            if (e.shiftKey) {
              redo()
            } else {
              undo()
            }
          }
          break
        case "y":
          if (!isInput) {
            e.preventDefault()
            redo()
          }
          break
      }
    }

    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [undo, redo, saveNow, handleCompile])

  const findBlockRecursive = useCallback((blocks: Block[], id: string): Block | undefined => {
    for (const b of blocks) {
      if (b.id === id) return b
      if (b.type === "group") {
        const found = findBlockRecursive((b.data as GroupBlockData).blocks || [], id)
        if (found) return found
      }
    }
    return undefined
  }, [])

  const selected = isLoaded ? findBlockRecursive(blocks, selectedId ?? "") : null

  function renderBlockList(blockList: Block[], depth: number = 0) {
    return blockList.flatMap((block) => {
      const isGroup = block.type === "group"
      const isExpanded = isGroup && expandedGroups.has(block.id)
      const items: ReactNode[] = [
        <SortableBlock
          key={block.id}
          block={block}
          depth={depth}
          isSelected={block.id === selectedId}
          onSelect={() => setSelectedId(block.id)}
          onRemove={() => removeBlock(block.id)}
          isExpanded={isExpanded}
          onToggleExpand={isGroup ? () => toggleExpand(block.id) : undefined}
          showCheckbox={selectionMode && !isGroup}
          isChecked={checkedBlocks.has(block.id)}
          onToggleCheck={() => toggleCheck(block.id)}
        />,
      ]
      if (isGroup && isExpanded) {
        const g = block.data as GroupBlockData
        items.push(...renderBlockList(g.blocks || [], depth + 1))
      }
      return items
    })
  }

  if (!isLoaded) {
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col md:flex-row md:h-screen">
      <aside className="hidden md:flex md:w-[320px] md:border-r md:flex-col">
        <div className="p-4 border-b min-h-[68px] flex items-center gap-2">
          <Button
            variant={selectionMode ? "default" : "outline"}
            size="xs"
            onClick={() => {
              setSelectionMode((prev) => !prev)
              if (selectionMode) setCheckedBlocks(new Set())
            }}
          >
            {selectionMode ? "Done" : "Select"}
          </Button>
          {selectionMode && checkedBlocks.size >= 2 && (
            <Button variant="outline" size="xs" onClick={groupSelected}>
              Group {checkedBlocks.size}
            </Button>
          )}
          {selectionMode && checkedBlocks.size > 0 && (
            <Button variant="ghost" size="xs" onClick={() => setCheckedBlocks(new Set())}>
              Clear
            </Button>
          )}
          <div className="mr-auto" />
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              {renderBlockList(blocks)}
            </SortableContext>
          </DndContext>
        </div>

        <div className="p-3 border-t flex gap-2 flex-wrap">
          {(["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math", "mermaid", "chart", "group"] as const).map((type) => (
            <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
              <Plus data-icon="inline-start" />
              {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "mermaid" ? "Mermaid" : type === "chart" ? "Chart" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
            </Button>
          ))}
        </div>
      </aside>

      <main className="flex-1 flex flex-col">
        <header className="p-4 border-b flex items-center justify-between gap-4 min-h-[68px]">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <Sheet>
              <SheetTrigger render={<Button variant="outline" size="icon-sm" className="md:hidden" />}>
                <List className="size-4" />
              </SheetTrigger>
              <SheetContent side="left" className="p-0 flex flex-col">
                <SheetHeader className="p-4 border-b shrink-0">
                  <SheetTitle>Blocks</SheetTitle>
                  <SheetDescription>
                    {blocks.length} block{blocks.length !== 1 ? "s" : ""} &middot; drag to reorder
                  </SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                      {renderBlockList(blocks)}
                    </SortableContext>
                  </DndContext>
                </div>
                <div className="p-3 border-t flex gap-2 flex-wrap shrink-0">
                  {(["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math", "mermaid", "chart", "group"] as const).map((type) => (
                    <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                      <Plus data-icon="inline-start" />
                      {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "mermaid" ? "Mermaid" : type === "chart" ? "Chart" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
                    </Button>
                  ))}
                </div>
              </SheetContent>
            </Sheet>
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0 -ml-1">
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
                <DropdownMenuItem onClick={() => createNewDraft()}>
                  New draft
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 100))}
              className="text-lg font-semibold border-none bg-transparent h-auto p-0 shadow-none focus-visible:ring-0 min-w-0 flex-1"
            />
          </div>
          <div className="flex items-center gap-0.5 -ml-1">
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-sm" disabled={!canUndo} onClick={undo} />}>
                <Undo2 className="size-4" />
              </TooltipTrigger>
              <TooltipContent side="bottom">Undo (Ctrl+Z)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-sm" disabled={!canRedo} onClick={redo} />}>
                <Redo2 className="size-4" />
              </TooltipTrigger>
              <TooltipContent side="bottom">Redo (Ctrl+Shift+Z)</TooltipContent>
            </Tooltip>
          </div>
          <Sheet onOpenChange={(open) => { if (open) loadVersions() }}>
            <Tooltip>
              <TooltipTrigger>
                <SheetTrigger render={<Button variant="outline" size="icon-sm" />}>
                  <History className="size-4" />
                </SheetTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">Version History</TooltipContent>
            </Tooltip>
            <SheetContent side="right" className="w-80 p-0">
              <SheetHeader className="p-4 border-b">
                <SheetTitle>Version History</SheetTitle>
                <SheetDescription>
                  {versions.length} saved version{versions.length !== 1 ? "s" : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {versions.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-8">No versions saved yet. Versions are created automatically when you save.</p>
                ) : (
                  versions.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => {
                        restoreVersion(v)
                        toast.success(`Restored version from ${new Date(v.timestamp).toLocaleString()}`)
                      }}
                      className="w-full text-left p-3 rounded-lg border hover:bg-muted/50 transition-colors"
                    >
                      <p className="text-sm font-medium truncate">{v.title}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <Clock className="size-3 text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">{new Date(v.timestamp).toLocaleString()}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{v.blockCount} block{v.blockCount !== 1 ? "s" : ""}</p>
                    </button>
                  ))
                )}
              </div>
            </SheetContent>
          </Sheet>
          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger>
                <Button size="sm" onClick={handleCompile} disabled={compile.isPending} className="font-medium">
                  {compile.isPending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{compile.isPending ? "Compiling..." : "Compile (Ctrl+Enter)"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger>
                <Button variant="outline" size="sm" onClick={handleCompileAndDownload} disabled={compile.isPending}>
                  <Download className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{compile.isPending ? "Compiling..." : "Download PDF"}</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="md:hidden h-6" />
            <Sheet>
              <SheetTrigger render={<Button variant="outline" size="icon-sm" className="md:hidden" />}>
                <FileText className="size-4" />
              </SheetTrigger>
              <SheetContent side="right" className="p-0 flex flex-col">
                <Tabs defaultValue="pdf" className="flex flex-col h-full gap-0">
                  <SheetHeader className="p-4 border-b shrink-0 flex flex-row items-center justify-between gap-4">
                    <TabsList variant="line" className="h-8">
                      <TabsTrigger value="pdf">PDF Preview</TabsTrigger>
                      <TabsTrigger value="source">Typst Source</TabsTrigger>
                    </TabsList>
                  </SheetHeader>
                  <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none">
                    <PdfPreview
                      pdfUrl={pdfUrl}
                      isCompiling={compile.isPending}
                      error={error}
                      onCompile={handleCompile}
                    />
                  </TabsContent>
                  <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
                    <SourceView source={currentSourceCode} title={title} />
                  </TabsContent>
                </Tabs>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          {selected ? (
            <div>
              {selected.type === "group" && (
                <div className="flex items-center gap-2 mb-4 pb-3 border-b">
                  <span className="text-xs text-muted-foreground">Group of {(selected.data as GroupBlockData).blocks?.length || 0} blocks</span>
                  <Button variant="outline" size="xs" onClick={() => ungroupBlock(selected.id)}>
                    Ungroup
                  </Button>
                  <Button variant="outline" size="xs" onClick={() => {
                    setSelectionMode(true)
                    setCheckedBlocks(new Set((selected.data as GroupBlockData).blocks?.map((b) => b.id) || []))
                  }}>
                    Select children
                  </Button>
                </div>
              )}
              <BlockEditor block={selected} onUpdate={updateBlock} enforceMandatory={pdfOptions.enforceMandatory} />
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Select a block to edit
            </div>
          )}
        </div>
      </main>

      <aside className="hidden md:flex md:w-[520px] md:border-l md:flex-col">
        <Tabs defaultValue="pdf" className="flex flex-col h-full gap-0">
          <div className="px-4 border-b min-h-[68px] flex items-center justify-between shrink-0 gap-2">
            <TabsList variant="line" className="h-8">
              <TabsTrigger value="pdf">PDF Preview</TabsTrigger>
              <TabsTrigger value="source">Typst Source</TabsTrigger>
            </TabsList>
            <div className="flex items-center gap-1">
              <AgentChat
                blocks={blocks}
                title={title}
                pdfOptions={pdfOptions}
                template={template}
                onBlocksChange={(newBlocks) => setBlocks(newBlocks as Block[])}
                onTitleChange={setTitle}
                onPdfOptionsChange={setPdfOptions}
              />
              <Sheet>
                <Tooltip>
                  <TooltipTrigger>
                    <SheetTrigger render={<Button variant="outline" size="icon-sm" />}>
                      <Settings2 className="size-4" />
                    </SheetTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Settings</TooltipContent>
                </Tooltip>
                <SheetContent side="right" className="w-80">
                  <SheetHeader>
                    <SheetTitle>Settings</SheetTitle>
                    <SheetDescription>
                      Configure theme, page layout, and formatting options
                    </SheetDescription>
                  </SheetHeader>
                  <div className="flex flex-col gap-4 p-4 pt-0">
                    <div className="flex items-center justify-between">
                      <Label>Theme</Label>
                      <div className="flex gap-1">
                        {([
                          { value: "light", icon: Sun },
                          { value: "dark", icon: Moon },
                          { value: "system", icon: Monitor },
                        ] as const).map(({ value, icon: Icon }) => (
                          <button
                            key={value}
                            onClick={() => setTheme(value)}
                            className={cn(
                              "inline-flex size-7 items-center justify-center rounded-[min(var(--radius-md),12px)] border transition-colors",
                              theme === value
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-background hover:bg-muted hover:text-foreground"
                            )}
                            title={value}
                          >
                            <Icon className="size-4" />
                          </button>
                        ))}
                      </div>
                    </div>
                    <Separator />
                    <div className="flex items-center justify-between">
                      <Label htmlFor="enforce-mandatory">Enforce Mandatory Fields</Label>
                      <button
                        id="enforce-mandatory"
                        role="switch"
                        aria-checked={pdfOptions.enforceMandatory}
                        onClick={() => setPdfOptions((p) => ({ ...p, enforceMandatory: !p.enforceMandatory }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.enforceMandatory ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.enforceMandatory ? "translate-x-4" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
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
                      <Label htmlFor="pdf-header">Header</Label>
                      <button
                        id="pdf-header"
                        role="switch"
                        aria-checked={pdfOptions.header}
                        onClick={() => setPdfOptions((p) => ({ ...p, header: !p.header }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.header ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.header ? "translate-x-4" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="pdf-footer">Footer</Label>
                      <button
                        id="pdf-footer"
                        role="switch"
                        aria-checked={pdfOptions.footer}
                        onClick={() => setPdfOptions((p) => ({ ...p, footer: !p.footer }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.footer ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.footer ? "translate-x-4" : "translate-x-0"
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
                        <Label htmlFor="figure-prefix">Figure Prefix</Label>
                        <Input
                          id="figure-prefix"
                          value={pdfOptions.figureLabelPrefix}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
                          className="w-24 text-xs"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <Label htmlFor="table-labels">Table Labels</Label>
                      <button
                        id="table-labels"
                        role="switch"
                        aria-checked={pdfOptions.tableLabels}
                        onClick={() => setPdfOptions((p) => ({ ...p, tableLabels: !p.tableLabels }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.tableLabels ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.tableLabels ? "translate-x-4" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
                    {pdfOptions.tableLabels && (
                      <div className="flex items-center justify-between">
                        <Label htmlFor="table-prefix">Table Prefix</Label>
                        <Input
                          id="table-prefix"
                          value={pdfOptions.tableLabelPrefix}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, tableLabelPrefix: e.target.value }))}
                          className="w-24 text-xs"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <Label htmlFor="code-labels">Code Labels</Label>
                      <button
                        id="code-labels"
                        role="switch"
                        aria-checked={pdfOptions.codeLabels}
                        onClick={() => setPdfOptions((p) => ({ ...p, codeLabels: !p.codeLabels }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.codeLabels ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.codeLabels ? "translate-x-4" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
                    {pdfOptions.codeLabels && (
                      <div className="flex items-center justify-between">
                        <Label htmlFor="code-prefix">Listing Prefix</Label>
                        <Input
                          id="code-prefix"
                          value={pdfOptions.codeLabelPrefix}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, codeLabelPrefix: e.target.value }))}
                          className="w-24 text-xs"
                        />
                      </div>
                    )}
                    <Separator />
                    <div className="flex items-center justify-between">
                      <Label htmlFor="page-start">Start Page #</Label>
                      <Input
                        id="page-start"
                        type="number"
                        min={1}
                        value={pdfOptions.pageNumberStart}
                        onChange={(e) => {
                          const v = parseInt(e.target.value)
                          setPdfOptions((p) => ({ ...p, pageNumberStart: isNaN(v) || v < 1 ? 1 : v }))
                        }}
                        className="w-20 text-right"
                      />
                    </div>
                    <Separator />
                    <div className="flex flex-col gap-2">
                      <Label>Accent Color</Label>
                      <div className="flex gap-2 items-center">
                        <Input
                          type="color"
                          value={pdfOptions.accentColor || "#000000"}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, accentColor: e.target.value }))}
                          className="w-8 h-8 p-0 border rounded cursor-pointer shrink-0"
                        />
                        <Input
                          type="text"
                          placeholder="Default (#000000)"
                          value={pdfOptions.accentColor || ""}
                          onChange={(e) => {
                            const val = e.target.value
                            if (val && !/^#[0-9a-fA-F]{0,6}$/.test(val)) return
                            setPdfOptions((p) => ({ ...p, accentColor: val }))
                          }}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div className="flex gap-1.5 mt-1">
                        {[
                          { label: "Default", color: "" },
                          { label: "Indigo", color: "#4f46e5" },
                          { label: "Emerald", color: "#10b981" },
                          { label: "Amber", color: "#f59e0b" },
                          { label: "Rose", color: "#f43f5e" },
                          { label: "Violet", color: "#8b5cf6" },
                        ].map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => setPdfOptions((p) => ({ ...p, accentColor: item.color }))}
                            className={cn(
                              "w-5 h-5 rounded-full border transition-transform hover:scale-110",
                              item.color === "" ? "bg-black border-foreground/30" : "",
                              pdfOptions.accentColor === item.color ? "ring-2 ring-primary ring-offset-1" : ""
                            )}
                            style={item.color ? { backgroundColor: item.color } : undefined}
                            title={item.label}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="page-margin">Page Margins</Label>
                      <Select
                        value={pdfOptions.margin || "normal"}
                        onValueChange={(v) => setPdfOptions((p) => ({ ...p, margin: v as any }))}
                      >
                        <SelectTrigger className="w-32 h-8 text-xs">
                          <SelectValue placeholder="Normal" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="compact">Compact (1.5cm)</SelectItem>
                            <SelectItem value="normal">Normal (2.5cm)</SelectItem>
                            <SelectItem value="wide">Wide (3.5cm)</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="paper-size">Paper Size</Label>
                      <Select
                        value={pdfOptions.paperSize || "a4"}
                        onValueChange={(v) => setPdfOptions((p) => ({ ...p, paperSize: v as any }))}
                      >
                        <SelectTrigger className="w-32 h-8 text-xs">
                          <SelectValue placeholder="A4" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="a4">A4</SelectItem>
                            <SelectItem value="us-letter">US Letter</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>

                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
          <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none">
            <PdfPreview
              pdfUrl={pdfUrl}
              isCompiling={compile.isPending}
              error={error}
              onCompile={handleCompile}
            />
          </TabsContent>
          <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
            <SourceView source={currentSourceCode} title={title} />
          </TabsContent>
        </Tabs>
      </aside>

    </div>
  )
}
