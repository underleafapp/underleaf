import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState, useRef, useCallback, useEffect, type ReactNode } from "react"
import { useDraft } from "@/lib/use-draft"
import {
  DndContext,
  DragOverlay,
  closestCenter,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DragMoveEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { Search, Settings2, Sun, Moon, Monitor, ChevronDown, List, FileText, Clock, GripVertical, X, Ellipsis, History, Play, Download, Plus, Book, LogIn, Check, Folder, Trash2, Sparkles, Pause } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ColorPicker } from "@/components/ui/color-picker"
import { EditorMenubar } from "@/components/editor-menubar"
import { MacosToolbar } from "@/components/macos-toolbar"
import { TerminalPanel, type TerminalPanelHandle } from "@/components/terminal-panel"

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
import { useAuth } from "@/lib/auth"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { AccountSettings } from "@/components/account-settings"
import { useTheme } from "@/lib/theme-provider"
import { ModeToggle } from "@/components/mode-toggle"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu"
import type { Block, BlockType, GroupBlockData, ImageBlockData, BarChartBlockData } from "@/types/block"
import { getDefaultBlockName, getDefaultData } from "@/types/block"
import { SortableBlock, BlockCardContent, icons, labels as blockLabels, getPreview } from "@/components/sortable-block"
import { BlockEditor } from "@/components/block-editor"
import { PdfPreview } from "@/components/pdf-preview"
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { motion, AnimatePresence } from "motion/react"

import { AgentChat } from "@/components/agent-chat"
import { useCompile, useExportDocx } from "@/lib/use-compile"
import { toast } from "sonner"
import { getTypstSource, type PdfOptions } from "@/lib/api"
import { getStorage, desktopOpenFile, desktopSaveAs, isTauriEnv, exportToUnderleafBlob, downloadBlob, importFromUnderleafFile } from "@/lib/storage-adapter"
import { SourceView } from "@/components/source-view"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
import { validateBlocks, validatePdfOptions, validateImageFile } from "@/lib/validation"
import { CompileError } from "@/lib/typst"
import type { BlockCulprit } from "@/lib/compile-diagnostics"

export const Route = createFileRoute("/new")({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { draft?: string; upgrade?: string } = {}
    if (typeof search.draft === "string") result.draft = search.draft
    if (typeof search.upgrade === "string") result.upgrade = search.upgrade
    return result
  },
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

function DragOverlayContent({ blockId, blocks }: { blockId: string; blocks: Block[] }) {
  const block = findBlockById(blocks, blockId)
  if (!block) return null
  return (
    <Card size="sm" className="opacity-50">
      <CardContent className="flex items-center gap-2">
        <GripVertical className="size-4 text-muted-foreground shrink-0" />
        <BlockCardContent block={block} />
      </CardContent>
    </Card>
  )
}


function MobileAuthButton({ showUpgrade }: { showUpgrade?: boolean }) {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) {
    return (
      <Button variant="outline" size="icon-sm" onClick={() => window.location.href = "/api/auth/google"}>
        <LogIn className="size-4" />
      </Button>
    )
  }
  return (
    <AccountSettings defaultOpen={showUpgrade}>
      <Button variant="outline" size="icon-sm" className="rounded-full">
        <Avatar className="size-4">
          {user.avatar_url ? (
            <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
          ) : (
            <AvatarFallback className="text-[8px]">{user.email.charAt(0).toUpperCase()}</AvatarFallback>
          )}
        </Avatar>
      </Button>
    </AccountSettings>
  )
}

function NewAssignment() {
  const { draft: requestedDraftId, upgrade } = Route.useSearch()
  const showUpgrade = upgrade === "1"
  const navigate = useNavigate()
  const { user } = useAuth()
  const userPlan = user?.plan ?? "anonymous"
  const { isLoaded, draftId, blocks, setBlocks, selectedId, setSelectedId, title, setTitle, pdfOptions, setPdfOptions, agentSessionId, setAgentSessionId, recentDrafts, switchDraft, createNewDraft, deleteDraft, undo, redo, canUndo, canRedo, pushUndo, saveNow, versions, loadVersions, restoreVersion } = useDraft(requestedDraftId, userPlan)

  const compileAbortControllerRef = useRef<AbortController | null>(null)

  const handleAbortCompile = useCallback(() => {
    compileAbortControllerRef.current?.abort()
  }, [])

  useEffect(() => {
    return () => {
      compileAbortControllerRef.current?.abort()
    }
  }, [])

  function countBlocks(bs: Block[]): number {
    let count = 0
    for (const b of bs) {
      count++
      if (b.type === "group") {
        count += countBlocks((b.data as GroupBlockData).blocks ?? [])
      }
    }
    return count
  }

  function getBlockLimit(): number {
    if (userPlan === "premium") return Infinity
    return 50
  }

  function canAddBlocks(current: Block[], adding: number): boolean {
    const limit = getBlockLimit()
    if (limit === Infinity) return true
    const total = countBlocks(current) + adding
    if (total > limit) {
      setShowUpgradeDialog("blocks")
      return false
    }
    return true
  }

  useEffect(() => {
    if (isLoaded && draftId) {
      navigate({
        to: "/new",
        search: { draft: draftId },
        replace: true,
      })
    }
  }, [draftId, isLoaded, navigate])
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [culprits, setCulprits] = useState<BlockCulprit[] | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())
  const [checkedBlocks, setCheckedBlocks] = useState<Set<string>>(new Set())
  const [selectionMode, setSelectionMode] = useState(false)
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [showUpgradeDialog, setShowUpgradeDialog] = useState<string | null>(null)
  const [blockSearch, setBlockSearch] = useState("")
  const [showBlockToolbar, setShowBlockToolbar] = useState(true)
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [restoredVersionId, setRestoredVersionId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [compileKey, setCompileKey] = useState(0)
  const [showTerminal, setShowTerminal] = useState(false)
  const terminalRef = useRef<TerminalPanelHandle>(null)
  const underleafInputRef = useRef<HTMLInputElement>(null)
  const lastPointerXRef = useRef(0)
  const lastPointerYRef = useRef(0)

  useEffect(() => {
    const handler = (e: PointerEvent) => {
      lastPointerXRef.current = e.clientX
      lastPointerYRef.current = e.clientY
    }
    window.addEventListener("pointermove", handler, { passive: true })
    return () => {
      window.removeEventListener("pointermove", handler)
    }
  }, [])

  function getDropPosition(overId: string): "before" | "inside" | "after" {
    const el = document.querySelector(`[data-block-id="${overId}"]`) as HTMLElement
    if (!el) return "inside"
    const rect = el.getBoundingClientRect()
    
    let translateY = 0
    let translateX = 0
    const transformStr = el.style.transform
    if (transformStr) {
      const match = transformStr.match(/translate3d\(([-0-9.]+)px,\s*([-0-9.]+)px/)
      if (match) {
        translateX = parseFloat(match[1]) || 0
        translateY = parseFloat(match[2]) || 0
      }
    }
    
    const originalLeft = rect.left - translateX
    const originalTop = rect.top - translateY
    
    const relativeX = (lastPointerXRef.current - originalLeft) / rect.width
    const relativeY = (lastPointerYRef.current - originalTop) / rect.height
    
    if (relativeX > 0.15) {
      if (relativeY < 0.25) return "before"
      if (relativeY > 0.75) return "after"
      return "inside"
    }
    if (relativeY < 0.5) return "before"
    return "after"
  }

  function insertAtInTree(blocks: Block[], targetId: string, blockToInsert: Block, position: "before" | "after"): Block[] {
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].id === targetId) {
        const result = [...blocks]
        result.splice(position === "before" ? i : i + 1, 0, blockToInsert)
        return result
      }
      if (blocks[i].type === "group") {
        const g = blocks[i].data as GroupBlockData
        const children = g.blocks || []
        const nestedResult = insertAtInTree(children, targetId, blockToInsert, position)
        if (nestedResult !== children) {
          return blocks.map((b) =>
            b.id === blocks[i].id
              ? { ...b, data: { ...g, blocks: nestedResult } }
              : b
          )
        }
      }
    }
    return blocks
  }
  const [centerTab, setCenterTab] = useState<"editor" | "agent">("editor")
  const [previewOpen, setPreviewOpen] = useState(false)
  const [hasUnviewedCompile, setHasUnviewedCompile] = useState(false)
  const [previewTab, setPreviewTab] = useState("pdf")

  const [agentStatus, setAgentStatus] = useState<"idle" | "thinking" | "waiting">("idle")
  const setAgentStatusWrapped = useCallback((status: "idle" | "thinking" | "waiting" | "compiling") => {
    setAgentStatus(status === "compiling" ? "thinking" : status)
  }, [])
  const [showBlocksOverlay, setShowBlocksOverlay] = useState(false)
  const [mobileBlocksOpen, setMobileBlocksOpen] = useState(false)
  const [hasUnviewedBlocks, setHasUnviewedBlocks] = useState(false)
  const [hasUnviewedAgentMessage, setHasUnviewedAgentMessage] = useState(false)
  const [hasUnviewedEditorSelection, setHasUnviewedEditorSelection] = useState(false)
  const lastBlocksRef = useRef(blocks)
  const agentUpdateStartRef = useRef(0)
  const lastSelectedIdRef = useRef(selectedId)
  const prevAgentStatusRef = useRef(agentStatus)

  useEffect(() => {
    if (selectedId !== lastSelectedIdRef.current) {
      lastSelectedIdRef.current = selectedId
      if (centerTab === "agent") {
        setHasUnviewedEditorSelection(true)
      }
    }
  }, [selectedId, centerTab])

  useEffect(() => {
    if (blocks !== lastBlocksRef.current) {
      lastBlocksRef.current = blocks
      if (agentStatus === "thinking") {
        setShowBlocksOverlay(true)
        agentUpdateStartRef.current = Date.now()
        if (!mobileBlocksOpen) {
          setHasUnviewedBlocks(true)
        }
      }
    }
  }, [blocks, agentStatus, mobileBlocksOpen])

  useEffect(() => {
    const wasThinking = prevAgentStatusRef.current === "thinking"
    const isFinished = agentStatus === "idle" || agentStatus === "waiting"
    if (wasThinking && isFinished && centerTab !== "agent") {
      setHasUnviewedAgentMessage(true)
    }
    prevAgentStatusRef.current = agentStatus
  }, [agentStatus, centerTab])

  useEffect(() => {
    if (showBlocksOverlay && agentStatus !== "thinking") {
      const elapsed = Date.now() - agentUpdateStartRef.current
      const remaining = Math.max(500 - elapsed, 0)
      const timer = setTimeout(() => setShowBlocksOverlay(false), remaining)
      return () => clearTimeout(timer)
    }
  }, [showBlocksOverlay, agentStatus])

  useEffect(() => {
    if (!pdfOptions.showSourceTab && previewTab !== "pdf") {
      setPreviewTab("pdf")
    }
  }, [pdfOptions.showSourceTab, previewTab])

  useEffect(() => {
    if (!pdfOptions.showAgentTab && centerTab === "agent") {
      setCenterTab("editor")
    }
  }, [pdfOptions.showAgentTab, centerTab])

  useEffect(() => {
    if (!isLoaded) return
    const stored = localStorage.getItem(`underleaf:centerTab:${draftId}`) as "editor" | "agent" | null
    if (stored) {
      setCenterTab(stored)
    }
  }, [isLoaded, draftId])

  useEffect(() => {
    if (!isLoaded) return
    localStorage.setItem(`underleaf:centerTab:${draftId}`, centerTab)
  }, [centerTab, draftId, isLoaded])

  const activeBlocks = blocks.filter(b => !b.disabled)
  const currentSourceCode = getTypstSource(title, activeBlocks, pdfOptions)

  const compile = useCompile()
  const exportDocx = useExportDocx()

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const handleDragEnterBlocks = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      setIsDraggingFile(true)
    }
  }, [])

  const handleDragLeaveBlocks = useCallback((e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDraggingFile(false)
  }, [])

  const handleDragOverBlocks = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
    }
  }, [])

  const handleDropOnBlocks = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDraggingFile(false)
    const underleafFiles = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith(".underleaf"))
    if (underleafFiles.length > 0) {
      const file = underleafFiles[0]
      const result = await importFromUnderleafFile(file)
      if ("error" in result) {
        toast.error(result.error)
        return
      }
      const newId = crypto.randomUUID()
      const storage = getStorage()
      await storage.save(newId, result.title, result.pdfOptions, result.blocks, null, result.template, undefined)
      await switchDraft(newId)
      toast.success(`Imported "${result.title}"`)
      return
    }
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"))
    if (files.length === 0) {
      toast.error("Drop image files or .underleaf files only")
      return
    }
    const newBlocks: Block[] = []
    const errors: string[] = []
    for (const file of files) {
      const error = validateImageFile(file)
      if (error) {
        errors.push(`${file.name}: ${error}`)
        continue
      }
      const id = crypto.randomUUID()
      const preview = URL.createObjectURL(file)
      const imgName = file.name.replace(/\.[^.]+$/, "")
      newBlocks.push({ id, type: "image" as const, data: { file, preview, caption: "", width: "100%" }, name: imgName })
    }
    if (newBlocks.length === 0) {
      toast.error(errors[0])
      return
    }
    setBlocks((prev) => {
      if (!canAddBlocks(prev, newBlocks.length)) return prev
      pushUndo()
      return [...prev, ...newBlocks]
    })
    setSelectedId(newBlocks[0].id)
    if (errors.length > 0) {
      toast.error(`${errors.length} file(s) skipped: ${errors[0]}`)
    }
  }, [pushUndo])

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(event.active.id.toString())
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveId(null)
    setDragOverGroupId(null)
  }, [])

  const handleDragMove = useCallback((event: DragMoveEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) {
      setDragOverGroupId(null)
      return
    }

    const overId = over.id.toString()
    const overBlock = findBlockRecursive(blocks, overId)

    if (overBlock?.type === "group") {
      const el = document.querySelector(`[data-block-id="${overId}"]`) as HTMLElement
      if (el) {
        const rect = el.getBoundingClientRect()
        let translateX = 0
        const transformStr = el.style.transform
        if (transformStr) {
          const match = transformStr.match(/translate3d\(([-0-9.]+)px/)
          if (match) {
            translateX = parseFloat(match[1]) || 0
          }
        }
        const originalLeft = rect.left - translateX
        const relativeX = (lastPointerXRef.current - originalLeft) / rect.width
        
        if (relativeX > 0.15) {
          setDragOverGroupId(overId)
          return
        }
      }
    }
    setDragOverGroupId(null)
  }, [blocks])

  const handleDragOver = useCallback((_event: DragOverEvent) => {
    // Handled in handleDragMove for continuous intent calculation
  }, [])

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
        // If dropping onto a group block, move the dragged block into it
        const overBlock = findBlockRecursive(prev, overId)
        if (overBlock?.type === "group" && overId !== activeId) {
          const cleanResult = removeFromBlocks(prev, activeId)
          if (!cleanResult) return prev
          const g = overBlock.data as GroupBlockData
          const dropPos = getDropPosition(overId)
          if (dropPos === "inside") {
            return cleanResult.blocks.map((b) =>
              b.id === overId
                ? { ...b, data: { ...g, blocks: [...(g.blocks || []), cleanResult.removed] } }
                : b
            )
          }
          return insertAtInTree(cleanResult.blocks, overId, cleanResult.removed, dropPos)
        }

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
        const dropPos = getDropPosition(overId)
        if (dropPos === "inside") {
          return cleaned.map((b) =>
            b.id === overId
              ? { ...b, data: { ...g, blocks: [...(g.blocks || []), removed] } }
              : b
          )
        }
        return insertAtInTree(cleaned, overId, removed, dropPos)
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

  const updateBlock = useCallback((id: string, data: Record<string, unknown>) => {
    setBlocks((prev) => updateBlockRecursive(prev, id, data))
  }, [])

  const updateBlockRecursive = useCallback((blocks: Block[], id: string, data: Record<string, unknown>): Block[] => {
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

  function cloneBlockData(data: Block["data"], type: BlockType): Block["data"] {
    if (type === "image") {
      return { ...data as ImageBlockData, preview: "" } as Block["data"]
    }
    if (type === "group") {
      const g = data as GroupBlockData
      return { ...g, blocks: g.blocks?.map((b) => ({ ...b, id: crypto.randomUUID(), data: cloneBlockData(b.data, b.type) })) ?? [] } as Block["data"]
    }
    if (type === "barchart") {
      const bc = data as BarChartBlockData
      return { ...bc, datasets: bc.datasets.map((d) => ({ ...d, data: [...d.data] })) } as Block["data"]
    }
    return { ...data } as Block["data"]
  }

  const duplicateBlock = useCallback((id: string) => {
    const block = findBlockRecursive(blocks, id)
    if (!block) return
    if (!canAddBlocks(blocks, 1)) return
    pushUndo()
    const newId = crypto.randomUUID() as string
    const duplicated: Block = {
      id: newId,
      type: block.type,
      name: block.name ? `${block.name} (copy)` : undefined,
      data: cloneBlockData(block.data, block.type),
    }
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id)
      if (idx === -1) return [...prev, duplicated]
      const result = [...prev]
      result.splice(idx + 1, 0, duplicated)
      return result
    })
    setSelectedId(newId)
  }, [blocks, pushUndo])

  const addBlock = useCallback((type: BlockType) => {
    if (!canAddBlocks(blocks, 1)) return
    pushUndo()
    const id = crypto.randomUUID()
    setBlocks((prev) => [...prev, { id, type, data: getDefaultData(type), name: getDefaultBlockName(type) }])
    setSelectedId(id)
  }, [blocks, pushUndo])

  const toggleExpand = useCallback((id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleBlockDisabled = useCallback((id: string) => {
    pushUndo()
    setBlocks((prev) => prev.map((b) => b.id === id ? { ...b, disabled: !b.disabled } : b))
  }, [pushUndo])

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
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    setError(null)
    setCulprits(null)
    try {
      const pdfBytes = await compile.mutateAsync({ title, blocks, pdfOptions, signal: controller.signal })
      const blob = new Blob([pdfBytes], { type: "application/pdf" })
      const url = URL.createObjectURL(blob)
      setPdfUrl(url)
      getStorage().saveVersionSnapshot(draftId, title, blocks, selectedId, pdfOptions)
      return url
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err
      }
      throw err
    }
  }, [title, blocks, pdfOptions, compile, draftId, selectedId])

  const handleAgentComplete = useCallback(async (latestBlocks: Block[], latestTitle: string, latestPdfOptions: PdfOptions) => {
    compileAbortControllerRef.current?.abort()
    const controller = new AbortController()
    compileAbortControllerRef.current = controller

    setError(null)
    try {
      const pdfBytes = await compile.mutateAsync({ title: latestTitle, blocks: latestBlocks, pdfOptions: latestPdfOptions, signal: controller.signal })
      const blob = new Blob([pdfBytes], { type: "application/pdf" })
      const url = URL.createObjectURL(blob)
      setPdfUrl(url)
      getStorage().saveVersionSnapshot(draftId, latestTitle, latestBlocks, selectedId, latestPdfOptions)
      return { success: true }
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return { success: false, error: "Compilation aborted" }
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined
      const fullError = details || message
      setError(fullError)
      return { success: false, error: fullError }
    }
  }, [compile, draftId, selectedId])

  const handleCompile = useCallback(async () => {
    if (compile.isPending) {
      handleAbortCompile()
      return
    }
    setCompileKey((k) => k + 1)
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
      if (!previewOpen) {
        setHasUnviewedCompile(true)
      }
      toast.success("PDF generated")
    } catch (err: any) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const diagnosis = await diagnoseCompilationErrors(blocks, title, pdfOptions)

        if (diagnosis.nonBlockError) {
          setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          setCulprits(diagnosis.culprits)
          setError(details || message)
        } else {
          setError(details || message)
          setCulprits(null)
        }
      } catch {
        setError(details || message)
        setCulprits(null)
      }
    }
  }, [compilePdf, validateBlocksFn, pdfOptions, title, previewOpen, blocks])

  const handleCompileAndDownload = useCallback(async () => {
    setCompileKey((k) => k + 1)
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
      if (err instanceof DOMException && err.name === "AbortError") {
        return
      }
      const message = err instanceof CompileError ? err.message : (err?.message || "Compilation failed")
      const details = err instanceof CompileError && err.details ? err.details : undefined

      try {
        const { diagnoseCompilationErrors } = await import("@/lib/compile-diagnostics")
        const diagnosis = await diagnoseCompilationErrors(blocks, title, pdfOptions)

        if (diagnosis.nonBlockError) {
          setError(`Template or PDF options error:\n${diagnosis.nonBlockError}`)
          setCulprits(null)
        } else if (diagnosis.culpritCount > 0) {
          setCulprits(diagnosis.culprits)
          setError(details || message)
        } else {
          setError(details || message)
          setCulprits(null)
        }
      } catch {
        setError(details || message)
        setCulprits(null)
      }
    }
  }, [compilePdf, title, validateBlocksFn, pdfOptions, blocks])

  const handleRunCodeBlock = useCallback(async (blockId: string, code: string, language: string, args: string) => {
    if (!isTauriEnv()) return
    try {
      const { invoke } = await import("@tauri-apps/api/core")
      await invoke("run_code_block", { blockId, code, language, args })
      setShowTerminal(true)
    } catch (err: any) {
      toast.error(err?.toString() || "Failed to run code block")
    }
  }, [])

  const handleExportDocx = useCallback(async () => {
    if (userPlan !== "premium") {
      setShowUpgradeDialog("export")
      return
    }
    const check = validateBlocksFn()
    if (!check.valid) {
      const firstError = Object.values(check.errors)[0]
      toast.error(firstError || "Some blocks have invalid data")
      return
    }
    if (!title.trim()) {
      toast.error("Assignment title is required")
      return
    }
    try {
      const blob = await exportDocx.mutateAsync({ title, blocks, pdfOptions })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${title.replace(/\s+/g, "_")}.docx`
      a.click()
      URL.revokeObjectURL(url)
      toast.success("Word document downloaded")
    } catch (err: any) {
      toast.error(err?.message || "Word export failed")
    }
  }, [title, blocks, pdfOptions, exportDocx, validateBlocksFn])

  const handleExportUnderleaf = useCallback(async () => {
    if (!title.trim()) {
      toast.error("Assignment title is required")
      return
    }
    try {
      const blob = await exportToUnderleafBlob(blocks, title, pdfOptions)
      const filename = `${title.replace(/\s+/g, "_")}.underleaf`
      downloadBlob(blob, filename)
      toast.success("Draft exported as .underleaf")
    } catch (err: any) {
      toast.error(err?.message || "Failed to export draft")
    }
  }, [blocks, title, pdfOptions])

  const handleImportUnderleaf = useCallback(async (file: File) => {
    if (!file.name.endsWith(".underleaf")) {
      toast.error("Please select a .underleaf file")
      return
    }
    try {
      const result = await importFromUnderleafFile(file)
      if ("error" in result) {
        toast.error(result.error)
        return
      }
      const newId = crypto.randomUUID()
      const storage = getStorage()
      await storage.save(newId, result.title, result.pdfOptions, result.blocks, null, result.template, undefined)
      await switchDraft(newId)
      toast.success(`Imported "${result.title}"`)
    } catch (err: any) {
      toast.error(err?.message || "Failed to import .underleaf file")
    }
  }, [switchDraft])

  const handleOpenFileBrowser = useCallback(() => {
    underleafInputRef.current?.click()
  }, [])

  const { theme, setTheme, resolvedTheme } = useTheme()

  const handleOpenVersionHistory = useCallback(() => {
    setVersionHistoryOpen(true)
    loadVersions()
  }, [loadVersions])

  const handleOpenFile = useCallback(async () => {
    const path = await desktopOpenFile()
    if (!path) return
    await switchDraft(path)
  }, [switchDraft])

  const handleSaveAs = useCallback(async () => {
    const path = await desktopSaveAs(title)
    if (!path) return
    saveNow()
  }, [title, saveNow])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        ((e.target as HTMLElement).isContentEditable ?? false)

      const isCmdOrCtrl = e.metaKey || e.ctrlKey

      if (isCmdOrCtrl) {
        switch (e.key.toLowerCase()) {
          case "o":
            if (!isInput) {
              e.preventDefault()
              if (isTauriEnv()) {
                handleOpenFile()
              } else {
                handleOpenFileBrowser()
              }
            }
            break
          case "s":
            e.preventDefault()
            if (e.shiftKey) {
              if (isTauriEnv()) {
                handleSaveAs()
              } else {
                handleExportUnderleaf()
              }
            } else {
              saveNow()
            }
            break
          case "enter":
            e.preventDefault()
            if (e.shiftKey) {
              handleCompileAndDownload()
            } else {
              handleCompile()
            }
            break
          case "n":
            if (!isInput) {
              e.preventDefault()
              createNewDraft()
            }
            break
          case "h":
            if (e.shiftKey && !isInput) {
              e.preventDefault()
              handleOpenVersionHistory()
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
      } else if (!isInput) {
        if (e.key === "?") {
          e.preventDefault()
          window.open("/help", "_self")
        }
      }
    }

    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [undo, redo, saveNow, handleCompile, handleCompileAndDownload, handleOpenVersionHistory, createNewDraft, handleOpenFileBrowser, handleExportUnderleaf, handleOpenFile, handleSaveAs])

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable) return

      const items = e.clipboardData?.items
      if (!items) return

      const imageItems = Array.from(items).filter((item) => item.type.startsWith("image/"))
      if (imageItems.length === 0) return

      e.preventDefault()

      const newBlocks: Block[] = []
      for (const item of imageItems) {
        const file = item.getAsFile()
        if (!file) continue
        const error = validateImageFile(file)
        if (error) {
          toast.error(`Pasted image: ${error}`)
          continue
        }
        const id = crypto.randomUUID()
        const preview = URL.createObjectURL(file)
        newBlocks.push({ id, type: "image" as const, data: { file, preview, caption: "", width: "100%" }, name: "Pasted image" })
      }

      if (newBlocks.length === 0) return

      pushUndo()
      setBlocks((prev) => [...prev, ...newBlocks])
      setSelectedId(newBlocks[0].id)
      toast.success(`${newBlocks.length} image(s) pasted`)
    }

    document.addEventListener("paste", handlePaste)
    return () => document.removeEventListener("paste", handlePaste)
  }, [pushUndo])

  const menuHandlersRef = useRef({
    addBlock,
    createNewDraft,
    handleOpenFile,
    handleOpenFileBrowser,
    saveNow,
    handleSaveAs,
    handleExportUnderleaf,
    handleCompile,
    handleCompileAndDownload,
    undo,
    redo,
    handleOpenVersionHistory,
    setShowBlockToolbar,
    setPdfOptions,
    setTheme,
  })
  menuHandlersRef.current = {
    addBlock,
    createNewDraft,
    handleOpenFile,
    handleOpenFileBrowser,
    saveNow,
    handleSaveAs,
    handleExportUnderleaf,
    handleCompile,
    handleCompileAndDownload,
    undo,
    redo,
    handleOpenVersionHistory,
    setShowBlockToolbar,
    setPdfOptions,
    setTheme,
  }

  useEffect(() => {
    if (!isTauriEnv()) return

    let unlisten: (() => void) | undefined
    let active = true

    ;(async () => {
      const { listen } = await import("@tauri-apps/api/event")
      if (!active) return
      unlisten = await listen<string>("menu-action", (event) => {
        const h = menuHandlersRef.current
        const action = event.payload
        if (action.startsWith("insert-")) {
          h.addBlock(action.slice("insert-".length) as BlockType)
          return
        }
        switch (action) {
          case "new-draft":
            h.createNewDraft(); break
          case "open-file":
            if (isTauriEnv()) {
              h.handleOpenFile()
            } else {
              h.handleOpenFileBrowser()
            }
            break
          case "save":
            h.saveNow(); break
          case "save-as":
            if (isTauriEnv()) {
              h.handleSaveAs()
            } else {
              h.handleExportUnderleaf()
            }
            break
          case "export-pdf":
            h.handleCompile(); break
          case "download-pdf":
            h.handleCompileAndDownload(); break
          case "undo":
            h.undo(); break
          case "redo":
            h.redo(); break
          case "version-history":
            h.handleOpenVersionHistory(); break
          case "show-blocks-toolbar":
            h.setShowBlockToolbar((p: boolean) => !p); break
          case "show-source-tab":
            h.setPdfOptions((p: any) => ({ ...p, showSourceTab: !p.showSourceTab })); break
          case "show-agent-tab":
            h.setPdfOptions((p: any) => ({ ...p, showAgentTab: !p.showAgentTab })); break
          case "theme-light":
            h.setTheme("light"); break
          case "theme-dark":
            h.setTheme("dark"); break
          case "theme-system":
            h.setTheme("system"); break
          case "page-numbers":
            h.setPdfOptions((p: any) => ({ ...p, pageNumbers: !p.pageNumbers })); break
          case "header":
            h.setPdfOptions((p: any) => ({ ...p, header: !p.header })); break
          case "footer":
            h.setPdfOptions((p: any) => ({ ...p, footer: !p.footer })); break
          case "syntax-highlighting":
            h.setPdfOptions((p: any) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting })); break
          case "help-center":
            window.open("/help", "_self"); break
          case "getting-started":
            window.open("/help/getting-started", "_self"); break
          case "block-types":
            window.open("/help/block-types", "_self"); break
          case "keyboard-shortcuts":
            window.open("/help/keyboard-shortcuts", "_self"); break
          case "about":
            window.open("/help/about", "_self"); break
          case "check-for-updates":
            import("@tauri-apps/plugin-updater").then(({ check }) => {
              check().then((update) => {
                if (update?.available) {
                  if (window.confirm(`Underleaf ${update.version} is available. Download and install now?`)) {
                    update.downloadAndInstall().then(() => {
                      alert("Update installed. Please restart the app.");
                    }).catch((e) => {
                      alert(`Failed to install update: ${e}`);
                    });
                  }
                } else {
                  alert("You're up to date!");
                }
              }).catch((e) => {
                alert(`Update check failed: ${e}`);
              });
            });
            break
        }
      })
      if (!active && unlisten) {
        unlisten()
        unlisten = undefined
      }
    })()

    return () => {
      active = false
      if (unlisten) {
        unlisten()
      }
    }
  }, [])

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

  function matchesSearch(block: Block, query: string): boolean {
    if (!query.trim()) return true
    const q = query.toLowerCase()
    const name = (block.name || blockLabels[block.type]).toLowerCase()
    if (name.includes(q)) return true
    if (blockLabels[block.type].toLowerCase().includes(q)) return true
    const preview = getPreview(block).toLowerCase()
    if (preview.includes(q)) return true
    if (block.type === "group") {
      const g = block.data as GroupBlockData
      return g.blocks?.some((child) => matchesSearch(child, q)) ?? false
    }
    return false
  }

  function renderBlockList(blockList: Block[], depth: number = 0) {
    return blockList.flatMap((block) => {
      const isGroup = block.type === "group"
      const isExpanded = isGroup && expandedGroups.has(block.id)
      const items: ReactNode[] = [
        <div key={block.id} data-block-id={block.id}>
          <SortableBlock
            block={block}
            depth={depth}
            isSelected={block.id === selectedId}
            onSelect={() => setSelectedId(block.id)}
            onRemove={() => removeBlock(block.id)}
            onDuplicate={() => duplicateBlock(block.id)}
            onRename={renameBlock}
            onToggleDisabled={() => toggleBlockDisabled(block.id)}
            onRunCodeBlock={isTauriEnv() ? (code, lang) => handleRunCodeBlock(block.id, code, lang, "") : undefined}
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

  useEffect(() => {
    document.body.style.overflow = "hidden"
    document.body.style.position = "fixed"
    document.body.style.width = "100%"
    document.body.style.height = "100%"
    return () => {
      document.body.style.overflow = ""
      document.body.style.position = ""
      document.body.style.width = ""
      document.body.style.height = ""
    }
  }, [])

  if (!isLoaded) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    )
  }

  return (
    <div className={cn("flex flex-col h-dvh overflow-hidden overscroll-none", isTauriEnv() && "pt-0")}>
      <input
        ref={underleafInputRef}
        type="file"
        accept=".underleaf"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (file) {
            await handleImportUnderleaf(file)
            e.target.value = ""
          }
        }}
      />
      {!isTauriEnv() && (
        <EditorMenubar
          recentDrafts={recentDrafts}
          canUndo={canUndo}
          canRedo={canRedo}
          showBlockToolbar={showBlockToolbar}
          showSourceTab={pdfOptions.showSourceTab ?? false}
          showAgentTab={pdfOptions.showAgentTab ?? true}
          pageNumbers={pdfOptions.pageNumbers ?? true}
          header={pdfOptions.header ?? true}
          footer={pdfOptions.footer ?? true}
          syntaxHighlighting={pdfOptions.syntaxHighlighting ?? true}
          compilePending={compile.isPending}
          onNewDraft={createNewDraft}
          onOpenDraft={switchDraft}
          onDeleteDraft={deleteDraft}
          onSave={saveNow}
          onUndo={undo}
          onRedo={redo}
          onCompile={handleCompile}
          onDownload={handleCompileAndDownload}
          onExportDocx={handleExportDocx}
          onImportUnderleaf={handleOpenFileBrowser}
          onExportUnderleaf={handleExportUnderleaf}
          onOpenVersionHistory={handleOpenVersionHistory}
          onShowBlockToolbarChange={setShowBlockToolbar}
          onShowSourceTabChange={(show) => setPdfOptions((p) => ({ ...p, showSourceTab: show }))}
          onShowAgentTabChange={(show) => setPdfOptions((p) => ({ ...p, showAgentTab: show }))}
          onPageNumbersChange={(show) => setPdfOptions((p) => ({ ...p, pageNumbers: show }))}
          onHeaderChange={(show) => setPdfOptions((p) => ({ ...p, header: show }))}
          onFooterChange={(show) => setPdfOptions((p) => ({ ...p, footer: show }))}
          onSyntaxHighlightingChange={(show) => setPdfOptions((p) => ({ ...p, syntaxHighlighting: show }))}
          enforceMandatory={pdfOptions.enforceMandatory ?? false}
          margin={pdfOptions.margin ?? "normal"}
          paperSize={pdfOptions.paperSize ?? "a4"}
          onEnforceMandatoryChange={(show) => setPdfOptions((p) => ({ ...p, enforceMandatory: show }))}
          onMarginChange={(margin) => setPdfOptions((p) => ({ ...p, margin: margin as any }))}
          onPaperSizeChange={(paperSize) => setPdfOptions((p) => ({ ...p, paperSize: paperSize as any }))}
          onAddBlock={addBlock}
        quickActions={[
          { id: "settings", icon: <Settings2 className="size-4" />, label: "Settings", onClick: () => setSettingsOpen((o) => !o) },
        ]}
        />
      )}
      {isTauriEnv() && (
        <MacosToolbar
          canUndo={canUndo}
          canRedo={canRedo}
          compilePending={compile.isPending}
          onUndo={undo}
          onRedo={redo}
          onCompile={handleCompile}
          onDownload={handleCompileAndDownload}
          onOpenVersionHistory={handleOpenVersionHistory}
          terminalActive={showTerminal}
          onToggleTerminal={() => setShowTerminal((v) => !v)}
          quickActions={[
            { id: "settings", icon: <Settings2 className="size-4" />, label: "Settings", onClick: () => setSettingsOpen((o) => !o) },
          ]}
        />
      )}
      <div className="flex flex-1 min-h-0 relative">
        <div className="hidden md:flex flex-col shrink-0 w-80">
          <div className={cn("flex flex-col flex-1 min-h-0 border-r bg-background/70 backdrop-blur-xl overflow-x-clip relative transition-opacity duration-200", isDraggingFile && "opacity-50")}>
            <AnimatePresence>
              {showBlocksOverlay && (
                <motion.div
                  key="blocks-updating-overlay"
                  className="absolute inset-0 z-20 bg-background"
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                >
                  <DotGridSpotlight
                    dotColor={resolvedTheme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.06)"}
                    activeDotColor={resolvedTheme === "dark" ? "rgba(255, 255, 255, 0.2)" : "rgba(0, 0, 0, 0.14)"}
                    spacing={14}
                    baseRadius={1.2}
                    activeRadius={2}
                    interactionRadius={160}
                    ambient
                  />
                </motion.div>
              )}
            </AnimatePresence>
            <div className="p-4 border-b border-border/50 space-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
                  <ChevronDown className="size-4 text-muted-foreground" />
                </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    {recentDrafts.map((d) => (
                      <div key={d.id} className="group flex items-center">
                        <DropdownMenuItem onClick={() => switchDraft(d.id)} className="flex-1 min-w-0">
                          <span className="truncate">{d.title}</span>
                        </DropdownMenuItem>
                        <button
                          className="flex items-center justify-center size-6 rounded-sm opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all shrink-0 mr-1"
                          onClick={(e) => { e.stopPropagation(); deleteDraft(d.id) }}
                          title="Delete draft"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    ))}
                    {recentDrafts.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem onClick={() => createNewDraft()}>
                    <Plus className="size-4" />
                    New draft
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 100))}
              placeholder="Assignment title"
              className="text-lg font-semibold border-none bg-input/30 dark:bg-background/70 h-auto p-0 shadow-none min-w-0 flex-1 hover:underline decoration-muted-foreground/30 underline-offset-4"
            />
            {!selectionMode && (
              <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
                  <Ellipsis className="size-4 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => { setSelectionMode(true); setCheckedBlocks(new Set()) }}>
                    Select blocks
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
            {selectionMode && (
              <div className="flex items-center gap-1">
                <Button variant="default" size="icon-xs" onClick={() => { setSelectionMode(false); setCheckedBlocks(new Set()) }} title="Done">
                  <Check className="size-3.5" />
                </Button>
                <Button variant="outline" size="xs" onClick={() => {
                  if (checkedBlocks.size === blocks.length) {
                    setCheckedBlocks(new Set())
                  } else {
                    setCheckedBlocks(new Set(blocks.map((b) => b.id)))
                  }
                }}>
                  {checkedBlocks.size === blocks.length ? "Deselect All" : "Select All"}
                </Button>
                {checkedBlocks.size >= 2 && (
                  <Button variant="outline" size="icon-xs" onClick={groupSelected} title="Group">
                    <Folder className="size-3.5" />
                  </Button>
                )}
                {checkedBlocks.size >= 1 && (
                  <>
                    <Button variant="destructive" size="icon-xs" onClick={deleteCheckedBlocks} title="Delete">
                      <Trash2 className="size-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-xs" onClick={() => setCheckedBlocks(new Set())} title="Clear">
                      <X className="size-3.5" />
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="px-3 pt-1 pb-0.5">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={blockSearch}
                onChange={(e) => setBlockSearch(e.target.value)}
                placeholder="Search blocks..."
                className="h-7 pl-7 text-xs rounded-md bg-input/30"
              />
              {blockSearch && (
                <button
                  onClick={() => setBlockSearch("")}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
            {blocks.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4">
                <Book className="size-10 opacity-40" />
                <p className="text-sm">No blocks yet</p>
                <p className="text-xs max-w-48">Add a cover page, section, or any block to get started</p>
                <div className="grid grid-cols-3 gap-2 mt-1">
                  {(["cover", "section", "code", "image", "problem", "table"] as const).map((type) => {
                    const Icon = icons[type]
                    return (
                      <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                        <Icon className="size-3.5" />
                        {type === "cover" ? "Cover" : type.charAt(0).toUpperCase() + type.slice(1)}
                      </Button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                  {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks)}
                </SortableContext>
                <DragOverlay>
                  {activeId ? (
                    <DragOverlayContent blockId={activeId} blocks={blocks} />
                  ) : null}
                </DragOverlay>
              </DndContext>
            )}
          </div>

          {showBlockToolbar && (
            <div className="p-3 border-t grid grid-cols-3 gap-2">
              {(["cover", "section", "code", "image", "problem", "table", "barchart", "appendix", "hr", "pagebreak", "math", "toc", "callout", "blockquote", "group"] as const).map((type) => {
                const Icon = icons[type]
                return (
                  <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                    <Icon className="size-3.5" />
                    {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "barchart" ? "Bar Chart" : type === "callout" ? "Callout" : type === "blockquote" ? "Block Quote" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
                  </Button>
                )
              })}
            </div>
          )}
          </div>

        </div>

      <Sheet open={versionHistoryOpen} onOpenChange={(open) => { setVersionHistoryOpen(open); if (open) { loadVersions(); setRestoredVersionId(null) } }}>
        <SheetContent side="right" className="w-80 p-0 flex flex-col">
          <SheetHeader className="p-4 pb-3 border-b">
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
                    setRestoredVersionId(v.id)
                    toast.success(`Restored version from ${new Date(v.timestamp).toLocaleString()}`)
                  }}
                  className={cn(
                    "w-full text-left p-3 rounded-lg border hover:bg-muted/50 transition-colors",
                    restoredVersionId === v.id && "border-primary ring-1 ring-primary bg-primary/5"
                  )}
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

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="w-80">
          <SheetHeader>
            <SheetTitle>Settings</SheetTitle>
            <SheetDescription>
              <span className="md:hidden">Configure theme, page layout, and formatting options</span>
              <span className="hidden md:inline">Configure labels, numbering, and colors</span>
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-4 p-4 pt-0">
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden">
              <Separator />
            </div>
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
              <Label htmlFor="show-agent">AI Agent Tab</Label>
              <button
                id="show-agent"
                role="switch"
                aria-checked={pdfOptions.showAgentTab}
                onClick={() => setPdfOptions((p) => ({ ...p, showAgentTab: !p.showAgentTab }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.showAgentTab ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.showAgentTab ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <div className="md:hidden">
              <Separator />
            </div>
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden">
              <Separator />
            </div>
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
            <div className="flex items-center justify-between">
              <Label htmlFor="math-labels">Math Prefix</Label>
              <button
                id="math-labels"
                role="switch"
                aria-checked={pdfOptions.mathLabels}
                onClick={() => setPdfOptions((p) => ({ ...p, mathLabels: !p.mathLabels }))}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                  pdfOptions.mathLabels ? "bg-primary" : "bg-input"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
                    pdfOptions.mathLabels ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            {pdfOptions.mathLabels && (
              <div className="flex items-center justify-between">
                <Label htmlFor="math-prefix">Prefix</Label>
                <Input
                  id="math-prefix"
                  value={pdfOptions.mathLabelPrefix}
                  onChange={(e) => setPdfOptions((p) => ({ ...p, mathLabelPrefix: e.target.value }))}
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
            <div className="flex items-center justify-between">
              <Label>Accent Color</Label>
              <ColorPicker
                value={pdfOptions.accentColor || ""}
                onChange={(v) => setPdfOptions((p) => ({ ...p, accentColor: v }))}
              />
            </div>
            <div className="md:hidden flex items-center justify-between">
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
            <div className="md:hidden flex items-center justify-between">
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

      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">

        {/* Mobile toolbar */}
        <div className="flex md:hidden items-center gap-2 px-3 py-2 border-b shrink-0">
          <div className="flex items-center gap-1">
            <MobileAuthButton showUpgrade={showUpgrade} />
          </div>
          <Sheet open={mobileBlocksOpen} onOpenChange={(open) => { setMobileBlocksOpen(open); if (open) setHasUnviewedBlocks(false) }}>
            <SheetTrigger render={<Button variant="outline" size="icon-sm" className="relative" data-cuelume-press />}>
              <List className="size-4" />
              {hasUnviewedBlocks && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background animate-pulse" />
              )}
            </SheetTrigger>
            <SheetContent side="left" className="p-0 flex flex-col" showCloseButton={false}>
              <div className="p-4 border-b space-y-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <DropdownMenu>
                    <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
                      <ChevronDown className="size-4 text-muted-foreground" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      {recentDrafts.map((d) => (
                        <div key={d.id} className="group flex items-center">
                          <DropdownMenuItem onClick={() => switchDraft(d.id)} className="flex-1 min-w-0">
                            <span className="truncate">{d.title}</span>
                          </DropdownMenuItem>
                          <button
                            className="flex items-center justify-center size-6 rounded-sm opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all shrink-0 mr-1"
                            onClick={(e) => { e.stopPropagation(); deleteDraft(d.id) }}
                            title="Delete draft"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      ))}
                      {recentDrafts.length > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuItem onClick={() => createNewDraft()}>
                        <Plus className="size-4" />
                        New draft
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value.slice(0, 100))}
                    placeholder="Assignment title"
              className="text-lg font-semibold border-none bg-input/30 dark:bg-background/70 h-auto p-0 shadow-none min-w-0 flex-1 hover:underline decoration-muted-foreground/30 underline-offset-4"
                  />
                  {!selectionMode && (
                    <DropdownMenu>
                      <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
                        <Ellipsis className="size-4 text-muted-foreground" />
                      </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
                        <DropdownMenuItem onClick={() => { setSelectionMode(true); setCheckedBlocks(new Set()) }}>
                          Select blocks
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {selectionMode && (
                  <div className="flex items-center gap-2">
                    <Button variant="default" size="icon-xs" onClick={() => { setSelectionMode(false); setCheckedBlocks(new Set()) }} title="Done">
                      <Check className="size-3.5" />
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => {
                      if (checkedBlocks.size === blocks.length) {
                        setCheckedBlocks(new Set())
                      } else {
                        setCheckedBlocks(new Set(blocks.map((b) => b.id)))
                      }
                    }}>
                      {checkedBlocks.size === blocks.length ? "Deselect All" : "Select All"}
                    </Button>
                    {checkedBlocks.size >= 2 && (
                      <Button variant="outline" size="icon-xs" onClick={groupSelected} title="Group">
                        <Folder className="size-3.5" />
                      </Button>
                    )}
                    {checkedBlocks.size >= 1 && (
                      <>
                        <Button variant="destructive" size="icon-xs" onClick={deleteCheckedBlocks} title="Delete">
                          <Trash2 className="size-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon-xs" onClick={() => setCheckedBlocks(new Set())} title="Clear">
                          <X className="size-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="px-3 pt-1 pb-0.5">
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    value={blockSearch}
                    onChange={(e) => setBlockSearch(e.target.value)}
                    placeholder="Search blocks..."
                    className="h-7 pl-7 text-xs rounded-md bg-input/30"
                  />
                  {blockSearch && (
                    <button
                      onClick={() => setBlockSearch("")}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2" onDragEnter={handleDragEnterBlocks} onDragLeave={handleDragLeaveBlocks} onDragOver={handleDragOverBlocks} onDrop={handleDropOnBlocks}>
                {blocks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4 py-8">
                    <Book className="size-10 opacity-40" />
                    <p className="text-sm">No blocks yet</p>
                    <p className="text-xs max-w-48">Add a cover page, section, or any block to get started</p>
                    <div className="grid grid-cols-3 gap-2 mt-1">
{(["cover", "section", "code", "image", "problem", "table", "callout"] as const).map((type) => {
                    const Icon = icons[type]
                    return (
                      <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                        <Icon className="size-3.5" />
                        {type === "cover" ? "Cover" : type === "callout" ? "Callout" : type.charAt(0).toUpperCase() + type.slice(1)}
                      </Button>
                    )
                  })}
                    </div>
                  </div>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
                    <SortableContext id="top-level" items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                      {renderBlockList(blockSearch ? blocks.filter((b) => matchesSearch(b, blockSearch)) : blocks)}
                    </SortableContext>
                    <DragOverlay>
                      {activeId ? (
                        <DragOverlayContent blockId={activeId} blocks={blocks} />
                      ) : null}
                    </DragOverlay>
                  </DndContext>
                )}
              </div>
              {showBlockToolbar && (
                <div className="px-3 pt-3 pb-4 border-t grid grid-cols-3 gap-2 shrink-0">
                  {(["cover", "section", "code", "image", "problem", "table", "barchart", "appendix", "hr", "pagebreak", "math", "toc", "callout", "blockquote", "group"] as const).map((type) => {
                    const Icon = icons[type]
                    return (
                      <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                        <Icon className="size-3.5" />
                        {type === "toc" ? "TOC" : type === "appendix" ? "Appendix" : type === "pagebreak" ? "Page Break" : type === "hr" ? "Divider" : type === "math" ? "Math" : type === "barchart" ? "Bar Chart" : type === "callout" ? "Callout" : type === "blockquote" ? "Block Quote" : type === "group" ? "Group" : type.charAt(0).toUpperCase() + type.slice(1)}
                      </Button>
                    )
                  })}
                </div>
              )}
            </SheetContent>
          </Sheet>
          <span className="flex-1 truncate text-sm font-medium text-center">{title || "Untitled"}</span>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center size-7 rounded-md hover:bg-muted transition-colors shrink-0">
              <Ellipsis className="size-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Download className="size-4" />
                  Export…
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onClick={handleExportUnderleaf}>
                    <Download className="size-4" />
                    Export as .underleaf
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleExportDocx}>
                    <FileText className="size-4" />
                    Export as Word
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled className="text-muted-foreground text-xs">
                    Word export may differ from PDF layout
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="icon-sm" onClick={() => setSettingsOpen(true)} data-cuelume-press>
            <Settings2 className="size-4" />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => { setPreviewOpen(true); setHasUnviewedCompile(false) }} className="relative" data-cuelume-press>
            <FileText className="size-4" />
            {hasUnviewedCompile && (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background" />
            )}
          </Button>
        </div>

        {/* Mobile quick actions */}
        <div className="md:hidden flex items-center gap-1 px-3 py-1.5 border-b overflow-x-auto">
          {pdfOptions.showAgentTab && (
          <Tabs value={centerTab} onValueChange={(v) => { 
            setCenterTab(v as "editor" | "agent"); 
            if (v === "agent") setHasUnviewedAgentMessage(false);
            if (v === "editor") setHasUnviewedEditorSelection(false);
          }} className="flex-row items-center gap-0">
            <TabsList variant="line" className="h-7">
              <TabsTrigger value="editor" className="text-xs px-1.5 relative">
                Editor
                {hasUnviewedEditorSelection && centerTab !== "editor" && (
                  <span className="absolute -top-px -right-px size-1.5 rounded-full bg-yellow-400 ring-1 ring-background" />
                )}
              </TabsTrigger>
              <TabsTrigger value="agent" className="text-xs px-1.5 relative">
                Agent
                {hasUnviewedAgentMessage && agentStatus !== "thinking" && centerTab !== "agent" && (
                  <span className="absolute -top-px -right-px size-1.5 rounded-full bg-yellow-400 ring-1 ring-background" />
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          )}
          <div className="ml-auto flex items-center gap-1">
            <ModeToggle />
            <Button variant="ghost" size="icon-sm" onClick={handleOpenVersionHistory} data-cuelume-press>
              <History className="size-4" />
            </Button>
            <div className="w-px h-5 bg-border" />
            <Button variant="outline" size="sm" onClick={handleCompile} data-cuelume-press>
            {compile.isPending ? <Pause className="size-4 fill-current" data-icon="inline-start" /> : <Play className="size-4" data-icon="inline-start" />}
            {compile.isPending ? "Abort" : "Compile"}
          </Button>
          <Button variant="outline" size="sm" onClick={handleCompileAndDownload} disabled={compile.isPending} data-cuelume-press>
            <Download className="size-4" />
            <span className="hidden md:inline">Download</span>
          </Button>
          </div>
        </div>

        <Tabs value={centerTab} onValueChange={(v) => { 
          setCenterTab(v as "editor" | "agent"); 
          if (v === "agent") setHasUnviewedAgentMessage(false);
          if (v === "editor") setHasUnviewedEditorSelection(false);
        }} className="flex flex-col flex-1 min-h-0 gap-0">
          <div className={cn("hidden md:flex items-center gap-2 px-4 border-b border-border/50 shrink-0 min-h-[36px]", !pdfOptions.showAgentTab && "md:hidden")}>
            <TabsList variant="line" className="h-7">
              <TabsTrigger value="editor" className="text-xs px-2 relative">
                Editor
                {hasUnviewedEditorSelection && centerTab !== "editor" && (
                  <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background" />
                )}
              </TabsTrigger>
              {pdfOptions.showAgentTab && (
                <TabsTrigger value="agent" className="text-xs px-2 relative">
                  Agent
                  {hasUnviewedAgentMessage && agentStatus !== "thinking" && centerTab !== "agent" && (
                    <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background" />
                  )}
                </TabsTrigger>
              )}
            </TabsList>
            <div className="xl:hidden ml-auto -mr-2">
              <Sheet open={previewOpen} onOpenChange={(open) => { setPreviewOpen(open); if (open) setHasUnviewedCompile(false) }}>
<SheetTrigger render={<Button variant="ghost" size="icon-sm" className="relative" data-cuelume-press />}>
                  <FileText className="size-4" />
                  {hasUnviewedCompile && (
                    <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-yellow-400 ring-1 ring-background" />
                  )}
                </SheetTrigger>
                <SheetContent side="right" className="p-0 flex flex-col" showCloseButton={false}>
                  <Tabs value={previewTab} onValueChange={setPreviewTab} className="flex flex-col h-full gap-0">
                    <SheetHeader className="p-4 border-b shrink-0 flex flex-row items-center justify-between gap-4">
                      <TabsList variant="line" className="h-8">
                        <TabsTrigger value="pdf">PDF Preview</TabsTrigger>
                        {pdfOptions.showSourceTab && <TabsTrigger value="source">Typst Source</TabsTrigger>}
                      </TabsList>
                      <Button variant="outline" size="icon-sm" onClick={handleCompile}>
                        {compile.isPending ? <Pause className="size-4 fill-current" /> : <Play className="size-4" />}
                      </Button>
                    </SheetHeader>
                    <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none">
                      <PdfPreview
                        pdfUrl={pdfUrl}
                        isCompiling={compile.isPending || agentStatus === "thinking"}
                        compileKey={compileKey}
                        error={error}
                        culprits={culprits}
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
          </div>
          {!pdfOptions.showAgentTab && (
            <div className="hidden md:flex xl:hidden fixed right-4 top-11 z-50">
              <Button variant="outline" size="icon-sm" className="rounded-lg shadow-md" onClick={() => setPreviewOpen(true)}>
                <FileText className="size-4" />
                {hasUnviewedCompile && (
                  <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-yellow-400 ring-2 ring-background" />
                )}
              </Button>
            </div>
          )}
          <TabsContent value="editor" className="flex-1 flex flex-col min-h-0 outline-none overflow-y-auto p-4 md:p-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom)+48px)]">
            {selected ? (
              <div>
                {selected.type === "group" && (
                  <div className="flex items-center gap-2 mb-4 pb-3 border-b">
                    <span className="text-xs text-muted-foreground">Group of {(selected.data as GroupBlockData).blocks?.length || 0} blocks</span>
                    <Button variant="outline" size="xs" onClick={() => ungroupBlock(selected.id)}>
                      Ungroup
                    </Button>
                  </div>
                )}
                <BlockEditor block={selected} onUpdate={updateBlock} onNameChange={renameBlock} enforceMandatory={pdfOptions.enforceMandatory} syntaxHighlighting={pdfOptions.syntaxHighlighting} onRunCodeBlock={isTauriEnv() ? handleRunCodeBlock : undefined} />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 px-4">
                <Book className="size-10 opacity-40" />
                <p className="text-sm">Select a block to edit</p>
                <p className="text-xs max-w-48">Choose a block from the sidebar or add one to get started</p>
                <div className="grid grid-cols-3 gap-2 mt-1">
                  {(["cover", "section", "code", "image", "problem", "table"] as const).map((type) => {
                    const Icon = icons[type]
                    return (
                      <Button key={type} variant="outline" size="xs" onClick={() => addBlock(type)}>
                        <Icon className="size-3.5" />
                        {type === "cover" ? "Cover" : type.charAt(0).toUpperCase() + type.slice(1)}
                      </Button>
                    )
                  })}
                </div>
              </div>
            )}
          </TabsContent>
          {pdfOptions.showAgentTab && (
            <TabsContent value="agent" className="flex-1 flex flex-col min-h-0 outline-none">
              <AgentChat
                sessionId={agentSessionId}
                onSessionIdChange={setAgentSessionId}
                blocks={blocks}
                title={title}
                pdfOptions={pdfOptions}
                onBlocksChange={(newBlocks) => {
                  setBlocks((prev) => {
                    if (!canAddBlocks(prev, Math.max(0, countBlocks(newBlocks) - countBlocks(prev)))) return prev
                    return newBlocks
                  })
                }}
                onTitleChange={setTitle}
                onPdfOptionsChange={setPdfOptions}
                embedded
                hideTrigger
                onStatusChange={setAgentStatusWrapped}
                onComplete={handleAgentComplete}
              />
            </TabsContent>
          )}
        </Tabs>

      </main>

        <div className="hidden xl:flex flex-col shrink-0 w-[520px]">
        <div className="flex flex-col flex-1 min-h-0 border-l bg-background/70 backdrop-blur-xl overflow-x-clip">
        <Tabs value={previewTab} onValueChange={setPreviewTab} className="flex flex-col h-full gap-0">
          {pdfOptions.showSourceTab && (
            <div className="flex items-center gap-2 px-3 border-b border-border/50 shrink-0 min-h-[36px]">
              <TabsList variant="line" className="h-7">
                <TabsTrigger value="pdf" className="text-xs px-2">PDF</TabsTrigger>
                <TabsTrigger value="source" className="text-xs px-2">Source</TabsTrigger>
              </TabsList>
            </div>
          )}
          <TabsContent value="pdf" className="flex-1 flex flex-col min-h-0 outline-none">
            <PdfPreview
              pdfUrl={pdfUrl}
              isCompiling={compile.isPending || agentStatus === "thinking"}
              compileKey={compileKey}
              error={error}
              culprits={culprits}
              onCompile={handleCompile}
            />
          </TabsContent>
          {pdfOptions.showSourceTab && (
            <TabsContent value="source" className="flex-1 flex flex-col min-h-0 outline-none overflow-hidden">
              <SourceView source={currentSourceCode} title={title} />
            </TabsContent>
          )}
        </Tabs>
        </div>

      </div>

      </div>

      {isTauriEnv() && (
        <TerminalPanel ref={terminalRef} visible={showTerminal} onClose={() => setShowTerminal(false)} />
      )}

      <Dialog open={showUpgradeDialog !== null} onOpenChange={(open: boolean) => { if (!open) setShowUpgradeDialog(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upgrade to Premium</DialogTitle>
            <DialogDescription>
              {showUpgradeDialog === "blocks"
                ? "You've reached the block limit for your current plan. Upgrade to Premium for unlimited blocks."
                : showUpgradeDialog === "drafts"
                  ? "You've reached the draft limit for your current plan. Upgrade to Premium for unlimited drafts."
                  : showUpgradeDialog === "export"
                    ? "Export to Word is a Premium feature. Upgrade to unlock it."
                    : "Upgrade to Premium for access to higher limits and better features."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-4">
            <Button
              variant="default"
              size="lg"
              className="justify-center gap-2"
              onClick={() => window.location.href = "/new?upgrade=1"}
            >
              <Sparkles className="size-4" />
              Upgrade to Premium — ₹99/month
            </Button>
          </div>
          {!user && (
            <p className="text-xs text-muted-foreground text-center">
              <a href="/api/auth/google" className="underline underline-offset-3 hover:text-foreground transition-colors">
                Sign in first
              </a>
              {" "}to upgrade your plan.
            </p>
          )}
        </DialogContent>
      </Dialog>

    </div>
  )
}
