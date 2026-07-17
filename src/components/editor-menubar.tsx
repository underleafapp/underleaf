import { useState, useCallback, useMemo, useEffect, type ReactNode } from "react"
import { Book, FileText, Code, Image, HelpCircle, Table, List, Bookmark, Minus, ArrowDownToLine, Sigma, BarChart3, Folder, Play, Download, History, Loader2, Save, Undo2, Redo2, Sun, Moon, Monitor, Plus, PanelRightClose, PanelLeftClose, ExternalLink, Keyboard } from "lucide-react"
import {
  Menubar,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
  MenubarSub,
  MenubarSubTrigger,
  MenubarSubContent,
  MenubarCheckboxItem,
} from "@/components/ui/menubar"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ModeToggle } from "@/components/mode-toggle"
import { useTheme } from "@/lib/theme-provider"
import type { DraftMeta } from "@/lib/draft-storage"
import type { BlockType } from "@/types/block"

const STORAGE_KEY = "talex-quick-actions"

interface ActionState {
  visible: boolean
  separatorBefore: boolean
}

function loadActionState(): Record<string, ActionState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {}
  return {}
}

function saveActionState(state: Record<string, ActionState>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function loadActionOrder(): string[] {
  try {
    const raw = localStorage.getItem("talex-quick-actions-order")
    if (raw) return JSON.parse(raw)
  } catch {}
  return []
}

function saveActionOrder(order: string[]) {
  localStorage.setItem("talex-quick-actions-order", JSON.stringify(order))
}

const blockIcon: Record<BlockType, typeof FileText> = {
  cover: Book,
  section: FileText,
  code: Code,
  image: Image,
  problem: HelpCircle,
  table: Table,
  toc: List,
  appendix: Bookmark,
  hr: Minus,
  pagebreak: ArrowDownToLine,
  math: Sigma,
  barchart: BarChart3,
  group: Folder,
}

const structureBlocks: { type: BlockType; label: string }[] = [
  { type: "cover", label: "Cover Page" },
  { type: "toc", label: "Table of Contents" },
  { type: "section", label: "Section" },
  { type: "appendix", label: "Appendix" },
  { type: "pagebreak", label: "Page Break" },
  { type: "hr", label: "Divider" },
]

const contentBlocks: { type: BlockType; label: string }[] = [
  { type: "code", label: "Code Block" },
  { type: "image", label: "Image" },
  { type: "table", label: "Table" },
  { type: "math", label: "Math" },
  { type: "barchart", label: "Bar Chart" },
  { type: "problem", label: "Problem" },
]

interface QuickAction {
  id: string
  icon: ReactNode
  activeIcon?: ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  isActive?: boolean
}

interface EditorMenubarProps {
  recentDrafts: DraftMeta[]
  canUndo: boolean
  canRedo: boolean
  showBlockToolbar: boolean
  showSourceTab: boolean
  pageNumbers: boolean
  header: boolean
  footer: boolean
  syntaxHighlighting: boolean
  compilePending: boolean
  leftSidebarOpen: boolean
  rightSidebarOpen: boolean
  onNewDraft: () => void
  onOpenDraft: (id: string) => void
  onSave: () => void
  onUndo: () => void
  onRedo: () => void
  onCompile: () => void
  onDownload: () => void
  onOpenVersionHistory: () => void
  onShowBlockToolbarChange: (show: boolean) => void
  onShowSourceTabChange: (show: boolean) => void
  onPageNumbersChange: (show: boolean) => void
  onHeaderChange: (show: boolean) => void
  onFooterChange: (show: boolean) => void
  onSyntaxHighlightingChange: (show: boolean) => void
  onAddBlock: (type: BlockType) => void
  onToggleLeftSidebar: () => void
  onToggleRightSidebar: () => void
  quickActions?: QuickAction[]
}

const BUILTIN_ACTIONS = ["history", "compile", "download", "theme"] as const

export function EditorMenubar({
  recentDrafts,
  canUndo,
  canRedo,
  showBlockToolbar,
  showSourceTab,
  pageNumbers,
  header,
  footer,
  syntaxHighlighting,
  compilePending,
  leftSidebarOpen,
  rightSidebarOpen,
  onNewDraft,
  onOpenDraft,
  onSave,
  onUndo,
  onRedo,
  onCompile,
  onDownload,
  onOpenVersionHistory,
  onShowBlockToolbarChange,
  onShowSourceTabChange,
  onPageNumbersChange,
  onHeaderChange,
  onFooterChange,
  onSyntaxHighlightingChange,
  onAddBlock,
  onToggleLeftSidebar,
  onToggleRightSidebar,
  quickActions = [],
}: EditorMenubarProps) {
  const { theme, setTheme } = useTheme()
  const [actionState, setActionState] = useState<Record<string, ActionState>>(() => loadActionState())
  const [actionOrder, setActionOrder] = useState<string[]>(() => loadActionOrder())

  const getAction = useCallback((id: string): ActionState => {
    return actionState[id] ?? { visible: true, separatorBefore: false }
  }, [actionState])

  const toggleVisibility = useCallback((id: string) => {
    setActionState((prev) => {
      const cur = prev[id] ?? { visible: true, separatorBefore: false }
      const next = { ...prev, [id]: { ...cur, visible: !cur.visible } }
      saveActionState(next)
      return next
    })
  }, [])

  const toggleSeparator = useCallback((id: string) => {
    setActionState((prev) => {
      const cur = prev[id] ?? { visible: true, separatorBefore: false }
      const next = { ...prev, [id]: { ...cur, separatorBefore: !cur.separatorBefore } }
      saveActionState(next)
      return next
    })
  }, [])

  const [modifierHeld, setModifierHeld] = useState(false)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) setModifierHeld(true)
    }
    const handleKeyUp = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) setModifierHeld(false)
    }
    const handleBlur = () => setModifierHeld(false)
    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", handleKeyUp)
    window.addEventListener("blur", handleBlur)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("keyup", handleKeyUp)
      window.removeEventListener("blur", handleBlur)
    }
  }, [])

  const orderedIds = useMemo(() => {
    const stored = actionOrder.length > 0 ? actionOrder : []
    const allDefault = ["history", "compile", "download", "theme", ...quickActions.map((a) => a.id)]
    if (stored.length === 0) return allDefault
    const result: string[] = []
    for (const id of stored) {
      if (allDefault.includes(id) && !result.includes(id)) {
        result.push(id)
      }
    }
    for (const id of allDefault) {
      if (!result.includes(id)) {
        result.push(id)
      }
    }
    return result
  }, [actionOrder, quickActions])

  const handleDropReorder = useCallback((fromId: string, toId: string) => {
    if (!fromId || fromId === toId) return
    setActionOrder((prev) => {
      const currentOrder = prev.length > 0 ? prev : ["history", "compile", "download", "theme", ...quickActions.map((a) => a.id)]
      const fromIdx = currentOrder.indexOf(fromId)
      const toIdx = currentOrder.indexOf(toId)
      if (fromIdx === -1 || toIdx === -1) return prev
      const next = [...currentOrder]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(toIdx, 0, moved)
      saveActionOrder(next)
      return next
    })
  }, [quickActions])

  const allExtraActions = actionOrder.length > 0
    ? actionOrder.map((id) => quickActions.find((a) => a.id === id)).filter(Boolean) as QuickAction[]
    : quickActions

  return (
    <Menubar className="rounded-none border-x-0 border-t-0 px-2 hidden md:flex">
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onNewDraft}>
            <Plus className="size-4" />
            New Draft
            <MenubarShortcut>⌘N</MenubarShortcut>
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>Open Draft…</MenubarSubTrigger>
            <MenubarSubContent>
              {recentDrafts.length === 0 ? (
                <MenubarItem disabled>No recent drafts</MenubarItem>
              ) : (
                recentDrafts.slice(0, 10).map((d) => (
                  <MenubarItem key={d.id} onClick={() => onOpenDraft(d.id)}>
                    <span className="truncate max-w-48">{d.title}</span>
                  </MenubarItem>
                ))
              )}
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem onClick={onSave}>
            <Save className="size-4" />
            Save
            <MenubarShortcut>⌘S</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onCompile}>
            <Play className="size-4" />
            Export PDF
            <MenubarShortcut>⌘⏎</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onDownload}>
            <Download className="size-4" />
            Download PDF
            <MenubarShortcut>⌘⇧⏎</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onOpenVersionHistory}>
            <History className="size-4" />
            Version History
            <MenubarShortcut>⌘H</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onUndo} disabled={!canUndo}>
            <Undo2 className="size-4" />
            Undo
            <MenubarShortcut>⌘Z</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onRedo} disabled={!canRedo}>
            <Redo2 className="size-4" />
            Redo
            <MenubarShortcut>⇧⌘Z</MenubarShortcut>
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>View</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            <MenubarRadioGroup value={theme} onValueChange={(v) => setTheme(v as "light" | "dark" | "system")}>
              <MenubarRadioItem value="light"><Sun className="size-4" /> Light</MenubarRadioItem>
              <MenubarRadioItem value="dark"><Moon className="size-4" /> Dark</MenubarRadioItem>
              <MenubarRadioItem value="system"><Monitor className="size-4" /> System</MenubarRadioItem>
            </MenubarRadioGroup>
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={showBlockToolbar} onCheckedChange={onShowBlockToolbarChange}>
            Show Blocks Toolbar
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={showSourceTab} onCheckedChange={onShowSourceTabChange}>
            Show Source Tab
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarItem onClick={onToggleLeftSidebar}>
            <PanelRightClose className="size-4" />
            {leftSidebarOpen ? "Hide Blocks Panel" : "Show Blocks Panel"}
            <MenubarShortcut>⌘B</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onToggleRightSidebar}>
            <PanelLeftClose className="size-4" />
            {rightSidebarOpen ? "Hide Preview Panel" : "Show Preview Panel"}
            <MenubarShortcut>⌘J</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={pageNumbers} onCheckedChange={onPageNumbersChange}>
            Page Numbers
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={header} onCheckedChange={onHeaderChange}>
            Header
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={footer} onCheckedChange={onFooterChange}>
            Footer
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={syntaxHighlighting} onCheckedChange={onSyntaxHighlightingChange}>
            Syntax Highlighting
          </MenubarCheckboxItem>
          {quickActions.length > 0 && (
            <>
              <MenubarSeparator />
              <MenubarSub>
                <MenubarSubTrigger>Quick Actions…</MenubarSubTrigger>
                <MenubarSubContent>
                  {BUILTIN_ACTIONS.map((id) => {
                    const labels: Record<string, string> = { history: "Version History", compile: "Compile", download: "Download", theme: "Theme" }
                    const state = getAction(id)
                    return (
                      <MenubarCheckboxItem key={id} checked={state.visible} onCheckedChange={() => toggleVisibility(id)}>
                        {labels[id]}
                      </MenubarCheckboxItem>
                    )
                  })}
                  {BUILTIN_ACTIONS.length > 0 && allExtraActions.length > 0 && <MenubarSeparator />}
                  <MenubarItem disabled className="text-xs text-muted-foreground">
                    Hold ⌘ and drag toolbar buttons to reorder
                  </MenubarItem>
                  <MenubarSeparator />
                  {allExtraActions.map((action) => {
                    const state = getAction(action.id)
                    return (
                      <div key={action.id}>
                        <MenubarCheckboxItem checked={state.visible} onCheckedChange={() => toggleVisibility(action.id)}>
                          <div className="flex items-center gap-1 min-w-0">
                            {action.label}
                          </div>
                        </MenubarCheckboxItem>
                        <MenubarItem
                          className="pl-7 text-xs text-muted-foreground"
                          onClick={() => toggleSeparator(action.id)}
                        >
                          {state.separatorBefore ? "— Remove separator above" : "+ Add separator above"}
                        </MenubarItem>
                      </div>
                    )
                  })}
                </MenubarSubContent>
              </MenubarSub>
            </>
          )}
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Insert</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            {structureBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className="size-4" />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarGroup>
            {contentBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className="size-4" />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarItem onClick={() => onAddBlock("group")}>
            <Folder className="size-4" />
            Group
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger>Help</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => window.open("/help", "_self")}>
            <ExternalLink className="size-4" />
            Help Center
            <MenubarShortcut>⌘?</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/help/getting-started", "_self")}>
            <Book className="size-4" />
            Getting Started
          </MenubarItem>
          <MenubarItem onClick={() => window.open("/help/block-types", "_self")}>
            <FileText className="size-4" />
            Block Types Guide
          </MenubarItem>
          <MenubarItem onClick={() => window.open("/help/keyboard-shortcuts", "_self")}>
            <Keyboard className="size-4" />
            Keyboard Shortcuts
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/help/about", "_self")}>
            <HelpCircle className="size-4" />
            About talex
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <div className="ml-auto flex items-center gap-0">
        {orderedIds.map((id) => {
          const state = getAction(id)
          if (!state.visible) return null

          if (id === "theme") {
            return (
              <div
                key={id}
                className={`flex items-center gap-0${modifierHeld ? " cursor-grab active:cursor-grabbing" : ""}${dragOverId === id ? " bg-accent/50 rounded-sm" : ""}`}
                draggable={modifierHeld}
                onDragStart={(e) => {
                  if (!(e.metaKey || e.ctrlKey)) { e.preventDefault(); return }
                  e.dataTransfer.effectAllowed = "move"
                  e.dataTransfer.setData("text/plain", id)
                }}
                onDragOver={(e) => {
                  if (!modifierHeld) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = "move"
                  setDragOverId(id)
                }}
                onDragLeave={() => setDragOverId(null)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOverId(null)
                  const fromId = e.dataTransfer.getData("text/plain")
                  if (fromId && fromId !== id) handleDropReorder(fromId, id)
                }}
                onDragEnd={() => setDragOverId(null)}
              >
                {state.separatorBefore && <div className="w-px h-5 bg-border mx-1 shrink-0" />}
                <ModeToggle />
              </div>
            )
          }

          let icon: ReactNode
          let label: string
          let onClick: () => void
          let disabled: boolean | undefined
          let isActive: boolean | undefined

          if (id === "history") {
            icon = <History className="size-4" />
            label = "Version History (⌘H)"
            onClick = onOpenVersionHistory
          } else if (id === "compile") {
            icon = compilePending ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />
            label = compilePending ? "Compiling..." : "Compile PDF (⌘⏎)"
            onClick = onCompile
            disabled = compilePending
          } else if (id === "download") {
            icon = <Download className="size-4" />
            label = compilePending ? "Compiling..." : "Download PDF (⌘⇧⏎)"
            onClick = onDownload
            disabled = compilePending
          } else {
            const extra = quickActions.find((a) => a.id === id)
            if (!extra) return null
            icon = extra.isActive ? (extra.activeIcon ?? extra.icon) : extra.icon
            label = extra.label
            onClick = extra.onClick
            disabled = extra.disabled
            isActive = extra.isActive
          }

          return (
            <div
              key={id}
              className={`flex items-center gap-0${modifierHeld ? " cursor-grab active:cursor-grabbing" : ""}${dragOverId === id ? " bg-accent/50 rounded-sm" : ""}`}
              draggable={modifierHeld}
              onDragStart={(e) => {
                if (!(e.metaKey || e.ctrlKey)) { e.preventDefault(); return }
                e.dataTransfer.effectAllowed = "move"
                e.dataTransfer.setData("text/plain", id)
              }}
              onDragOver={(e) => {
                if (!modifierHeld) return
                e.preventDefault()
                e.dataTransfer.dropEffect = "move"
                setDragOverId(id)
              }}
              onDragLeave={() => setDragOverId(null)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOverId(null)
                const fromId = e.dataTransfer.getData("text/plain")
                if (fromId && fromId !== id) handleDropReorder(fromId, id)
              }}
              onDragEnd={() => setDragOverId(null)}
            >
              {state.separatorBefore && <div className="w-px h-5 bg-border mx-1 shrink-0" />}
              <Tooltip>
                <TooltipTrigger>
                  <Button variant="ghost" size="icon-sm" onClick={onClick} disabled={disabled} className={isActive ? "bg-accent" : undefined}>
                    {icon}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{label}</TooltipContent>
              </Tooltip>
            </div>
          )
        })}
      </div>
    </Menubar>
  )
}
