import { createFileRoute } from "@tanstack/react-router"
import { useState, useRef, useCallback, useEffect, type ReactNode } from "react"
import { useDraft } from "@/lib/use-draft"
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { Plus, Settings2, Sparkles, Sun, Moon, Monitor, ChevronDown, List, FileText, Clock, GripVertical, PanelRightOpen, PanelLeftOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ColorPicker } from "@/components/ui/color-picker"
import { EditorMenubar } from "@/components/editor-menubar"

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
import { getDefaultBlockName } from "@/types/block"
import { SortableBlock, BlockCardContent } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { AgentChat } from "@/components/agent-chat"

import { useCompile } from "@/lib/use-compile"
import { toast } from "sonner"
import { getTypstSource } from "@/lib/api"
import { saveVersionSnapshot } from "@/lib/draft-storage"
import { SourceView } from "@/components/source-view"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
import { validateBlocks, validatePdfOptions, validateImageFile } from "@/lib/validation"
import { CompileError } from "@/lib/typst"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => ({
    draft: typeof search.draft === "string" ? search.draft : (undefined as string | undefined),
  }),
  component: NewAssignment,
})

function findBlockById(blocks: Block[], id: string): Block | undefined {
  for (const b of blocks) {
    if (b.id === id) return b
    if (b.type === "group") {
      const found = findBlockById((b.data as GroupBlockData).blocks || [], id)
      if (found) return found
    }
  }
  return undefined
}

function useResizeHandle(
  ref: React.RefObject<HTMLDivElement | null>,
  onResize: (delta: number) => void,
) {
  const isDragging = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault()
      isDragging.current = true
      document.body.style.cursor = "col-resize"
      document.body.style.userSelect = "none"
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return
      onResize(e.movementX)
    }

    const onMouseUp = () => {
      if (isDragging.current) {
        isDragging.current = false
        document.body.style.cursor = ""
        document.body.style.userSelect = ""
      }
    }

    el.addEventListener("mousedown", onMouseDown)
    document.addEventListener("mousemove", onMouseMove)
    document.addEventListener("mouseup", onMouseUp)

    return () => {
      el.removeEventListener("mousedown", onMouseDown)
      document.removeEventListener("mousemove", onMouseMove)
      document.removeEventListener("mouseup", onMouseUp)
    }
  }, [ref, onResize])
}

function DragOverlayContent({ blockId, blocks }: { blockId: string; blocks: Block[] }) {
  const block = findBlockById(blocks, blockId)
  if (!block) return null
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-2">
        <GripVertical className="size-4 text-muted-foreground shrink-0" />
        <BlockCardContent block={block} />
      </CardContent>
    </Card>
  )
}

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
    case "barchart":
      return { title: "", labels: ["A", "B", "C"], datasets: [{ label: "Dataset", data: [1, 2, 3] }], caption: "", colors: ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7", "#F97316", "#EC4899", "#14B8A6"], barBorderRadius: 1, showValues: false }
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
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [showBlockToolbar, setShowBlockToolbar] = useState(true)
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [agentChatOpen, setAgentChatOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true)
  const [rightSidebarOpen, setRightSidebarOpen] = useState(true)
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(320)
  const [rightSidebarWidth, setRightSidebarWidth] = useState(520)

  useEffect(() => {
    try {
      const lw = localStorage.getItem("talex-left-width")
      if (lw) setLeftSidebarWidth(parseInt(lw))
      const rw = localStorage.getItem("talex-right-width")
      if (rw) setRightSidebarWidth(parseInt(rw))
      const lo = localStorage.getItem("talex-left-open")
      if (lo !== null) setLeftSidebarOpen(lo === "true")
      const ro = localStorage.getItem("talex-right-open")
      if (ro !== null) setRightSidebarOpen(ro === "true")
    } catch {}
  }, [])

  const toggleLeftSidebar = useCallback(() => {
    setLeftSidebarOpen((p) => {
      localStorage.setItem("talex-left-open", String(!p))
      return !p
    })
  }, [])

  const toggleRightSidebar = useCallback(() => {
    setRightSidebarOpen((p) => {
      localStorage.setItem("talex-right-open", String(!p))
      return !p
    })
  }, [])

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

  const handleDragOverBlocks = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
    }
  }, [])

  const handleDropOnBlocks = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"))
    if (files.length === 0) {
      toast.error("Drop image files only")
      return
    }
    for (const file of files) {
      const error = validateImageFile(file)
      if (error) {
        toast.error(error)
        continue
      }
      pushUndo()
      const id = crypto.randomUUID()
      const preview = URL.createObjectURL(file)
      const imgName = file.name.replace(/\.[^.]+$/, "")
      setBlocks((prev) => [...prev, { id, type: "image", data: { file, preview, caption: "", width: "100%" }, name: imgName }])
      setSelectedId(id)
    }
  }, [pushUndo])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(event.active.id.toString())
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveId(null)
    setDragOverGroupId(null)
  }, [])

  const handleDragOver = useCallback((_event: DragOverEvent) => {
    const overId = _event.over?.id?.toString() ?? null
    const overBlock = overId ? findBlockRecursive(blocks, overId) : null
    setDragOverGroupId(overBlock?.type === "group" ? overId : null)
  }, [blocks])

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setActiveId(null)
    setDragOverGroupId(null)
    const { active, over } = event
    if (!over || active.id === over.id) return

    const activeId = active.id.toString()
    const overId = over.id.toString()
    const activeContainerId = active.data.current?.sortable?.containerId
    const overContainerId = over.data.current?.sortable?.containerId

    // Same container → splice within that container's array
    if (activeContainerId === overContainerId) {
      pushUndo()
      setBlocks((prev) => {
        if (activeContainerId === "top-level") {
          const oldIdx = prev.findIndex((b) => b.id === activeId)
          const newIdx = prev.findIndex((b) => b.id === overId)
          if (oldIdx === -1 || newIdx === -1) return prev
          const result = [...prev]
          const [removed] = result.splice(oldIdx, 1)
          result.splice(newIdx, 0, removed)
          return result
        }
        return prev.map((b) => {
          if (b.id === activeContainerId && b.type === "group") {
            const g = b.data as GroupBlockData
            const children = g.blocks || []
            const oldIdx = children.findIndex((c) => c.id === activeId)
            const newIdx = children.findIndex((c) => c.id === overId)
            if (oldIdx === -1 || newIdx === -1) return b
            const newChildren = [...children]
            const [removed] = newChildren.splice(oldIdx, 1)
            newChildren.splice(newIdx, 0, removed)
            return { ...b, data: { ...g, blocks: newChildren } }
          }
          return b
        })
      })
      return
    }

    // Cross-container → remove from source, insert at target
    pushUndo()
    setBlocks((prev) => {
      const cleanResult = removeFromBlocks(prev, activeId)
      if (!cleanResult) return prev
      const { blocks: cleaned, removed } = cleanResult

      const overBlock = findBlockRecursive(cleaned, overId)

      if (overBlock?.type === "group") {
        const g = overBlock.data as GroupBlockData
        return cleaned.map((b) =>
          b.id === overId
            ? { ...b, data: { ...g, blocks: [...(g.blocks || []), removed] } }
            : b
        )
      }

      if (overContainerId === "top-level") {
        const idx = cleaned.findIndex((b) => b.id === overId)
        if (idx === -1) return prev
        const result = [...cleaned]
        result.splice(idx, 0, removed)
        return result
      }

      return cleaned.map((b) => {
        if (b.id === overContainerId && b.type === "group") {
          const g = b.data as GroupBlockData
          const children = g.blocks || []
          const idx = children.findIndex((c) => c.id === overId)
          const newChildren = [...children]
          if (idx === -1) {
            newChildren.push(removed)
          } else {
            newChildren.splice(idx, 0, removed)
          }
          return { ...b, data: { ...g, blocks: newChildren } }
        }
        return b
      })
    })
  }, [pushUndo, blocks])

  function removeFromBlocks(
    list: Block[],
    id: string,
  ): { blocks: Block[]; removed: Block } | null {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        const removed = list[i]
        return { blocks: [...list.slice(0, i), ...list.slice(i + 1)], removed }
      }
      if (list[i].type === "group") {
        const g = list[i].data as GroupBlockData
        const result = removeFromBlocks(g.blocks || [], id)
        if (result) {
          const updated = {
            ...list[i],
            data: { ...g, blocks: result.blocks },
          }
          return {
            blocks: [...list.slice(0, i), updated, ...list.slice(i + 1)],
            removed: result.removed,
          }
        }
      }
    }
    return null
  }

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

  const renameBlock = useCallback((id: string, name: string) => {
    pushUndo()
    setBlocks((prev) => prev.map((b) => b.id === id ? { ...b, name } : b))
  }, [pushUndo])

  const removeBlock = useCallback((id: string) => {
    pushUndo()
    setSelectedId((prev) => prev === id ? null : prev)
    setCheckedBlocks((prev) => { const next = new Set(prev); next.delete(id); return next })
    setBlocks((prev) => removeBlockRecursive(prev, id))
  }, [pushUndo])

  const deleteCheckedBlocks = useCallback(() => {
    pushUndo()
    const ids = [...checkedBlocks]
    setSelectedId((prev) => ids.includes(prev!) ? null : prev)
    setCheckedBlocks(new Set())
    setBlocks((prev) => ids.reduce((acc, id) => removeBlockRecursiveInPlace(acc, id), prev))
  }, [pushUndo, checkedBlocks])

  const removeBlockRecursiveInPlace = useCallback((blocks: Block[], id: string): Block[] => {
    return blocks.reduce<Block[]>((acc, b) => {
      if (b.id === id) return acc
      if (b.type === "group") {
        const g = b.data as GroupBlockData
        acc.push({ ...b, data: { ...g, blocks: removeBlockRecursiveInPlace(g.blocks || [], id) } })
        return acc
      }
      acc.push(b)
      return acc
    }, [])
  }, [])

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
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type), name: getDefaultBlockName(type) }])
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
    }
  }, [compilePdf, title, validateBlocksFn, pdfOptions])

  const { theme, setTheme } = useTheme()

  const handleOpenVersionHistory = useCallback(() => {
    setVersionHistoryOpen(true)
    loadVersions()
  }, [loadVersions])

  const leftResizeRef = useRef<HTMLDivElement>(null)
  const rightResizeRef = useRef<HTMLDivElement>(null)

  useResizeHandle(leftResizeRef, useCallback((delta: number) => {
    setLeftSidebarWidth((p) => {
      const next = Math.max(200, Math.min(600, p + delta))
      localStorage.setItem("talex-left-width", String(next))
      return next
    })
  }, []))

  useResizeHandle(rightResizeRef, useCallback((delta: number) => {
    setRightSidebarWidth((p) => {
      const next = Math.max(300, Math.min(800, p - delta))
      localStorage.setItem("talex-right-width", String(next))
      return next
    })
  }, []))

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement

      const meta = e.metaKey || e.ctrlKey
      if (!meta) return

      switch (e.key.toLowerCase()) {
        case "b":
          if (!isInput) { e.preventDefault(); toggleLeftSidebar() }
          break
        case "j":
          if (!isInput) { e.preventDefault(); toggleRightSidebar() }
          break
        case "h":
          e.preventDefault()
          handleOpenVersionHistory()
          break
        case "?":
          if (e.shiftKey) { e.preventDefault(); window.open("/help", "_self") }
          break
      }

      switch (e.key.toLowerCase()) {
        case "s":
          e.preventDefault()
          saveNow()
          break
        case "enter":
          if (e.shiftKey) {
            e.preventDefault()
            handleCompileAndDownload()
          } else {
            e.preventDefault()
            handleCompile()
          }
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
  }, [undo, redo, saveNow, handleCompile, handleCompileAndDownload, toggleLeftSidebar, toggleRightSidebar, handleOpenVersionHistory])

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
        <div key={block.id}>
          <SortableBlock
            block={block}
            depth={depth}
            isSelected={block.id === selectedId}
            onSelect={() => setSelectedId(block.id)}
            onRemove={() => removeBlock(block.id)}
            onRename={renameBlock}
            isDragOver={block.id === dragOverGroupId}
            isExpanded={isExpanded}
            onToggleExpand={isGroup ? () => toggleExpand(block.id) : undefined}
            showCheckbox={selectionMode && !isGroup}
            isChecked={checkedBlocks.has(block.id)}
            onToggleCheck={() => toggleCheck(block.id)}
          />
        </div>,
      ]
      if (isGroup && isExpanded) {
        const g = block.data as GroupBlockData
        const childBlocks = g.blocks || []
        items.push(
          <div key={`${block.id}-children`} className="space-y-2">
            <SortableContext id={block.id} items={childBlocks.map((c) => c.id)} strategy={verticalListSortingStrategy}>
              {childBlocks.map((child) => (
                <div key={child.id}>
                  {renderBlockList([child], depth + 1)}
                </div>
              ))}
            </SortableContext>
          </div>
        )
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
    <div className="flex flex-col md:h-screen">
      <EditorMenubar
        recentDrafts={recentDrafts}
        canUndo={canUndo}
        canRedo={canRedo}
        showBlockToolbar={showBlockToolbar}
        showSourceTab={pdfOptions.showSourceTab ?? false}
        pageNumbers={pdfOptions.pageNumbers ?? true}
        header={pdfOptions.header ?? true}
        footer={pdfOptions.footer ?? true}
        syntaxHighlighting={pdfOptions.syntaxHighlighting ?? true}
        compilePending={compile.isPending}
        onNewDraft={createNewDraft}
        onOpenDraft={switchDraft}
        onSave={saveNow}
        onUndo={undo}
        onRedo={redo}
        onCompile={handleCompile}
        onDownload={handleCompileAndDownload}
        onOpenVersionHistory={handleOpenVersionHistory}
        onShowBlockToolbarChange={setShowBlockToolbar}
        onShowSourceTabChange={(show) => setPdfOptions((p) => ({ ...p, showSourceTab: show }))}
        onPageNumbersChange={(show) => setPdfOptions((p) => ({ ...p, pageNumbers: show }))}
        onHeaderChange={(show) => setPdfOptions((p) => ({ ...p, header: show }))}
        onFooterChange={(show) => setPdfOptions((p) => ({ ...p, footer: show }))}
        onSyntaxHighlightingChange={(show) => setPdfOptions((p) => ({ ...p, syntaxHighlighting: show }))}
        onAddBlock={addBlock}
        leftSidebarOpen={leftSidebarOpen}
        rightSidebarOpen={rightSidebarOpen}
        onToggleLeftSidebar={toggleLeftSidebar}
        onToggleRightSidebar={toggleRightSidebar}
        quickActions={[
          { id: "ai-chat", icon: <Sparkles className="size-4" />, label: "AI Assistant", onClick: () => setAgentChatOpen((o) => !o), isActive: agentChatOpen },
          { id: "settings", icon: <Settings2 className="size-4" />, label: "Settings", onClick: () => setSettingsOpen((o) => !o) },
        ]}
      />
      <div className="flex flex-1 min-h-0">
        <div
          className={cn(
            "relative hidden md:flex flex-col border-r transition-[width] duration-150 ease-out overflow-hidden shrink-0",
            !leftSidebarOpen && "w-0 min-w-0 border-r-0"
          )}
          style={{ width: leftSidebarOpen ? leftSidebarWidth : 0 }}
        >
          <div className="p-4 border-b space-y-2">
            <div className="flex items-center gap-2 min-w-0">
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
                  <DropdownMenuItem onClick={() => createNewDraft()}>
                    New draft
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 100))}
                placeholder="Assignment title"
                className="text-lg font-semibold border-none bg-transparent h-auto p-0 shadow-none focus-visible:ring-0 min-w-0 flex-1"
              />
            </div>
            <div className="flex items-center gap-2">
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
                <Button variant="destructive" size="xs" onClick={deleteCheckedBlocks}>
                  Delete {checkedBlocks.size}
                </Button>
              )}
              {selectionMode && checkedBlocks.size > 0 && (
                <Button variant="ghost" size="xs" onClick={() => setCheckedBlocks(new Set())}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2" onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
              <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                {renderBlockList(blocks)}
              </SortableContext>
              <DragOverlay>
                {activeId ? (
                  <div className="w-[320px] shadow-2xl">
                    <DragOverlayContent blockId={activeId} blocks={blocks} />
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          </div>

          {showBlockToolbar && (
            <div className="p-3 border-t flex gap-2 flex-wrap">
              {(["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math", "barchart", "group"] as const).map((type) => (
                <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                  <Plus data-icon="inline-start" />
                  {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "barchart" ? "Bar Chart" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
                </Button>
              ))}
            </div>
          )}

          {leftSidebarOpen && (
            <div
              ref={leftResizeRef}
              className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary/50 active:bg-primary transition-colors"
            />
          )}
        </div>

      {!leftSidebarOpen && (
        <button
          onClick={toggleLeftSidebar}
          className="hidden md:flex items-center justify-center w-5 h-full border-r hover:bg-muted transition-colors shrink-0"
          title="Show blocks panel"
        >
          <PanelRightOpen className="size-3.5 text-muted-foreground" />
        </button>
      )}

      <Sheet open={versionHistoryOpen} onOpenChange={(open) => { setVersionHistoryOpen(open); if (open) loadVersions() }}>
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

      <main className="flex-1 flex flex-col min-w-0">

        {/* Mobile toolbar */}
        <div className="flex md:hidden items-center gap-2 px-3 py-2 border-b shrink-0">
          <Sheet>
            <SheetTrigger render={<Button variant="outline" size="icon-sm" />}>
              <List className="size-4" />
            </SheetTrigger>
            <SheetContent side="left" className="p-0 flex flex-col">
              <SheetHeader className="p-4 border-b shrink-0">
                <SheetTitle>Blocks</SheetTitle>
                <SheetDescription>
                  {blocks.length} block{blocks.length !== 1 ? "s" : ""} &middot; drag to reorder
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-3 space-y-2" onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                  <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                    {renderBlockList(blocks)}
                  </SortableContext>
                  <DragOverlay>
                    {activeId ? (
                      <div className="w-[280px] shadow-2xl">
                        <DragOverlayContent blockId={activeId} blocks={blocks} />
                      </div>
                    ) : null}
                  </DragOverlay>
                </DndContext>
              </div>
              {showBlockToolbar && (
                <div className="p-3 border-t flex gap-2 flex-wrap shrink-0">
                  {(["cover", "section", "code", "image", "problem", "table", "toc", "appendix", "hr", "pagebreak", "math", "barchart", "group"] as const).map((type) => (
                    <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                      <Plus data-icon="inline-start" />
                      {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "barchart" ? "Bar Chart" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
                    </Button>
                  ))}
                </div>
              )}
            </SheetContent>
          </Sheet>
          <span className="flex-1 truncate text-sm font-medium text-center">{title || "Untitled"}</span>
          <Sheet>
            <SheetTrigger render={<Button variant="outline" size="icon-sm" />}>
              <FileText className="size-4" />
            </SheetTrigger>
            <SheetContent side="right" className="p-0 flex flex-col">
              <Tabs defaultValue="pdf" className="flex flex-col h-full gap-0">
                <SheetHeader className="p-4 border-b shrink-0 flex flex-row items-center justify-between gap-4">
                  <TabsList variant="line" className="h-8">
                    <TabsTrigger value="pdf">PDF Preview</TabsTrigger>
                    {pdfOptions.showSourceTab && <TabsTrigger value="source">Typst Source</TabsTrigger>}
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
                {pdfOptions.showSourceTab && (
                  <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
                    <SourceView source={currentSourceCode} title={title} />
                  </TabsContent>
                )}
              </Tabs>
            </SheetContent>
          </Sheet>
        </div>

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
              <BlockEditor block={selected} onUpdate={updateBlock} onNameChange={renameBlock} enforceMandatory={pdfOptions.enforceMandatory} />
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Select a block to edit
            </div>
          )}
        </div>
      </main>

      {!rightSidebarOpen && (
        <button
          onClick={toggleRightSidebar}
          className="hidden md:flex items-center justify-center w-5 h-full border-l hover:bg-muted transition-colors shrink-0"
          title="Show preview panel"
        >
          <PanelLeftOpen className="size-3.5 text-muted-foreground" />
        </button>
      )}

      <div
        className={cn(
          "relative hidden md:flex flex-col border-l transition-[width] duration-150 ease-out overflow-hidden shrink-0",
          !rightSidebarOpen && "w-0 min-w-0 border-l-0"
        )}
        style={{ width: rightSidebarOpen ? rightSidebarWidth : 0 }}
      >
        <Tabs defaultValue="pdf" className="flex flex-col h-full gap-0">
          <div className="flex items-center gap-2 px-2 border-b shrink-0 min-h-[32px]">
            <TabsList variant="line" className="h-6 gap-1">
              <TabsTrigger value="pdf" className="text-[11px] px-1.5 h-5">PDF</TabsTrigger>
              {pdfOptions.showSourceTab && <TabsTrigger value="source" className="text-[11px] px-1.5 h-5">Source</TabsTrigger>}
            </TabsList>
            <div className="ml-auto flex items-center gap-0.5">
              <AgentChat
                blocks={blocks}
                title={title}
                pdfOptions={pdfOptions}
                template={template}
                open={agentChatOpen}
                onOpenChange={setAgentChatOpen}
                onBlocksChange={(newBlocks) => setBlocks(newBlocks as Block[])}
                onTitleChange={setTitle}
                onPdfOptionsChange={setPdfOptions}
              />
              <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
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
                      <Label htmlFor="show-source">Typst Source Tab</Label>
                      <button
                        id="show-source"
                        role="switch"
                        aria-checked={pdfOptions.showSourceTab}
                        onClick={() => setPdfOptions((p) => ({ ...p, showSourceTab: !p.showSourceTab }))}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          pdfOptions.showSourceTab ? "bg-primary" : "bg-input"
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                            pdfOptions.showSourceTab ? "translate-x-4" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
                    <Separator />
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
                    <Separator />
                    <div className="flex items-center justify-between">
                      <Label htmlFor="figure-labels">Figure Prefix</Label>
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
                        <Label htmlFor="figure-prefix">Prefix</Label>
                        <Input
                          id="figure-prefix"
                          value={pdfOptions.figureLabelPrefix}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
                          className="w-24 text-xs"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <Label htmlFor="table-labels">Table Prefix</Label>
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
                        <Label htmlFor="table-prefix">Prefix</Label>
                        <Input
                          id="table-prefix"
                          value={pdfOptions.tableLabelPrefix}
                          onChange={(e) => setPdfOptions((p) => ({ ...p, tableLabelPrefix: e.target.value }))}
                          className="w-24 text-xs"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <Label htmlFor="code-labels">Code Prefix</Label>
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
                        <Label htmlFor="code-prefix">Prefix</Label>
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
                      <Label htmlFor="page-start">Start Page</Label>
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
                    <div className="flex items-center justify-between">
                      <Label htmlFor="page-offset">Page Offset</Label>
                      <Input
                        id="page-offset"
                        type="number"
                        min={0}
                        value={pdfOptions.pageNumberOffset}
                        onChange={(e) => {
                          const v = parseInt(e.target.value)
                          setPdfOptions((p) => ({ ...p, pageNumberOffset: isNaN(v) || v < 0 ? 0 : v }))
                        }}
                        className="w-20 text-right"
                      />
                    </div>
                    <Separator />
                    <div className="flex flex-col gap-2">
                      <Label>Accent Color</Label>
                      <ColorPicker
                        value={pdfOptions.accentColor || ""}
                        onChange={(v) => setPdfOptions((p) => ({ ...p, accentColor: v }))}
                      />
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
          {pdfOptions.showSourceTab && (
            <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
              <SourceView source={currentSourceCode} title={title} />
            </TabsContent>
          )}
        </Tabs>

        {rightSidebarOpen && (
          <div
            ref={rightResizeRef}
            className="absolute left-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary/50 active:bg-primary transition-colors"
          />
        )}
      </div>

      </div>
    </div>
  )
}
