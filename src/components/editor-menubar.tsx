import { useState, useEffect, type ReactNode } from "react"
import { modDisplay } from "@/lib/platform"
import { Analytics } from "@/lib/analytics"
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  pointerWithin,
  type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext,
  useSortable,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { BookIcon, FileTextIcon, CodeIcon, ImageIcon, QuestionIcon, TableIcon, ListIcon, BookmarkIcon, MinusIcon, ArrowLineDownIcon, SigmaIcon, ChartBarHorizontalIcon, FlowArrowIcon, ScribbleLoopIcon, WarningIcon, QuotesIcon, BookOpenIcon, UserIcon, BriefcaseIcon, GraduationCapIcon, GitBranchIcon, PlayIcon, DownloadSimpleIcon, ClockCounterClockwiseIcon, FloppyDiskIcon, ArrowCounterClockwiseIcon, ArrowClockwiseIcon, SunIcon, MoonIcon, MonitorIcon, PlusIcon, ArrowSquareOutIcon, KeyboardIcon, ShieldIcon, LightbulbIcon, SignInIcon, TrashIcon, UploadIcon, SquaresFourIcon, CheckSquareIcon, SquareIcon, CheckIcon, IconContext,   RowsIcon, ListBulletsIcon, NumberCircleOneIcon, LinkIcon, BookOpenTextIcon } from "@phosphor-icons/react"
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
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { SignInDialog } from "@/components/sign-in-dialog"
import { ModeToggle } from "@/components/mode-toggle"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useTheme } from "@/lib/theme-provider"
import { useAuth } from "@/lib/auth"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { AccountSettings } from "@/components/account-settings"

import type { BlockType } from "@/types/block"
import { blockColors } from "@/components/sortable-block"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore, hasUploadingImages } from "@/lib/upload-store"

interface ActionState {
  visible: boolean
}

function isSeparator(id: string) {
  return id.startsWith("__separator__")
}

const ACTION_STATE_KEY = "underleaf-quick-actions-state:v1"

function loadActionState(): Record<string, ActionState> {
  try {
    const raw = localStorage.getItem(ACTION_STATE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {}
  return {}
}

const ACTION_ORDER_KEY = "underleaf-quick-actions-order:v1"

function saveActionState(state: Record<string, ActionState>) {
  try {
    localStorage.setItem(ACTION_STATE_KEY, JSON.stringify(state))
  } catch {}
}

function loadActionOrder(): string[] {
  try {
    const raw = localStorage.getItem(ACTION_ORDER_KEY)
    if (raw) return JSON.parse(raw)
  } catch {}
  return []
}

function saveActionOrder(order: string[]) {
  try {
    localStorage.setItem(ACTION_ORDER_KEY, JSON.stringify(order))
  } catch {}
}

const blockIcon: Record<BlockType, typeof FileTextIcon> = {
  cover: BookIcon,
  section: FileTextIcon,
  code: CodeIcon,
  image: ImageIcon,
  problem: QuestionIcon,
  table: TableIcon,
  toc: ListIcon,
  appendix: BookmarkIcon,
  hr: MinusIcon,
  pagebreak: ArrowLineDownIcon,
  math: SigmaIcon,
  barchart: ChartBarHorizontalIcon,
  mermaid: FlowArrowIcon,
  drawing: ScribbleLoopIcon,
  callout: WarningIcon,
  blockquote: QuotesIcon,
  definition: BookOpenIcon,
  contact: UserIcon,
  experience: BriefcaseIcon,
  education: GraduationCapIcon,
  project: GitBranchIcon,
  shape: RowsIcon,
  list: ListBulletsIcon,
  footnote: NumberCircleOneIcon,
  ref: LinkIcon,
  bibliography: BookOpenTextIcon,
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
  { type: "mermaid", label: "Mermaid Diagram" },
  { type: "drawing", label: "Drawing" },
  { type: "problem", label: "Problem" },
  { type: "callout", label: "Callout" },
  { type: "blockquote", label: "Block Quote" },
  { type: "definition", label: "Definition" },
]

const resumeBlocks: { type: BlockType; label: string }[] = [
  { type: "contact", label: "Contact" },
  { type: "experience", label: "Experience" },
  { type: "education", label: "Education" },
  { type: "project", label: "Project" },
]

const layoutBlocks: { type: BlockType; label: string }[] = [
  { type: "shape", label: "Shape" },
  { type: "list", label: "List" },
  { type: "footnote", label: "Footnote" },
  { type: "ref", label: "Reference" },
  { type: "bibliography", label: "Bibliography" },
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
  compilePending: boolean
  onNewDraft: () => void
  onNewFromTemplate?: () => void
  onSaveAsTemplate?: () => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => void
  onSave: () => void
  onUndo: () => void
  onRedo: () => void
  onCompile: () => void
  onDownload: () => void
  onExportDocx: () => void
  onExportMarkdown: () => void
  onExportHtml: () => void
  onImportUnderleaf: () => void
  onImportPdf: () => void
  onImportDocx: () => void
  onExportUnderleaf: () => void
  onOpenVersionHistory: () => void
  onAddBlock: (type: BlockType) => void
  selectionMode?: boolean
  checkedCount?: number
  totalCount?: number
  onSelectAll?: () => void
  onDeselectAll?: () => void
  onDeleteSelected?: () => void
  onStartSelection?: () => void
  quickActions?: QuickAction[]
  leftPanelWidth?: number
  rightPanelWidth?: number
}

const BUILTIN_ACTIONS = ["history", "download", "theme"] as const

class CmdPointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: "onPointerDown" as const,
      handler: ({ nativeEvent: event }: { nativeEvent: PointerEvent }) => {
        return event.metaKey || event.ctrlKey
      },
    },
  ]
}

function ToolbarButton({
  id,
  icon,
  label,
  onClick,
  disabled,
  isActive,
  isTheme,
  isSep,
}: {
  id: string
  icon?: ReactNode
  label?: string
  onClick?: () => void
  disabled?: boolean
  isActive?: boolean
  isTheme?: boolean
  isSep?: boolean
}) {
  const { setNodeRef, listeners, transform, isDragging } = useSortable({ id })

  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging ? 0.5 : 1,
    cursor: isDragging ? "grabbing" : "grab",
  }

  if (isSep) {
    return (
      <div ref={setNodeRef} style={style} className="flex items-center gap-0" {...listeners}>
        <div className="flex items-center justify-center w-4">
          <div className="w-px h-5 bg-border shrink-0" />
        </div>
      </div>
    )
  }

  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-0" {...listeners}>
      {isTheme ? (
        <Tooltip>
          <TooltipTrigger render={<ModeToggle />} />
          <TooltipContent side="bottom">Toggle theme</TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" onClick={onClick} disabled={disabled} className={isActive ? "bg-accent" : undefined} data-cuelume-press={id === "agent" ? "sparkle" : ""}>{icon}</Button>} />
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function AuthToolbarButton() {
  const { user, loading } = useAuth()
  const [signInOpen, setSignInOpen] = useState(false)

  if (loading) return null

  if (!user) {
    return (
      <>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" onClick={() => setSignInOpen(true)}><SignInIcon className="size-4" /></Button>} />
          <TooltipContent side="bottom">Sign in</TooltipContent>
        </Tooltip>
        <SignInDialog open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to Underleaf" description="Sign in to save your work to the cloud." />
      </>
    )
  }

  return (
    <AccountSettings>
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="icon-sm" className="rounded-full"><Avatar className="size-5">{user.avatar_url ? (<AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />) : (<AvatarFallback className="text-[10px]">{user.email.charAt(0).toUpperCase()}</AvatarFallback>)}</Avatar></Button>} />
        <TooltipContent side="bottom">Account</TooltipContent>
      </Tooltip>
    </AccountSettings>
  )
}

export function EditorMenubar({
  compilePending: compilePendingProp,
  onNewDraft,
  onNewFromTemplate,
  onSaveAsTemplate,
  onOpenDraft,
  onDeleteDraft,
  onSave,
  onUndo,
  onRedo,
  onCompile,
  onDownload,
  onExportDocx,
  onExportMarkdown,
  onExportHtml,
  onImportUnderleaf,
  onImportPdf,
  onImportDocx,
  onExportUnderleaf,
  onOpenVersionHistory,
  onAddBlock,
  selectionMode,
  checkedCount = 0,
  totalCount: _totalCount,
  onSelectAll = () => {},
  onDeselectAll = () => {},
  onDeleteSelected = () => {},
  onStartSelection = () => {},
  quickActions = [],
  leftPanelWidth,
  rightPanelWidth,
}: EditorMenubarProps) {
  const showBlockDock = useEditorUIStore((s) => s.showBlockDock)
  const setShowBlockDock = useEditorUIStore((s) => s.setShowBlockDock)
  const { theme, setTheme } = useTheme()
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const title = useDraftStore((s) => s.title)
  const setTitle = useDraftStore((s) => s.setTitle)
  const recentDrafts = useDraftStore((s) => s.recentDrafts)
  const canUndo = useDraftStore((s) => s.canUndo)
  const canRedo = useDraftStore((s) => s.canRedo)
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)
  const isUploadingImages = useUploadStore((s) => hasUploadingImages(s.uploads))
  const compilePending = compilePendingProp || isUploadingImages
  const [actionState, setActionState] = useState<Record<string, ActionState>>(() => loadActionState())
  const [actionOrder, setActionOrder] = useState<string[]>(() => loadActionOrder())
  useEffect(() => { saveActionOrder(actionOrder) }, [actionOrder])

  const titleLeft = (() => {
    if (leftPanelWidth == null || rightPanelWidth == null) return undefined
    return `calc(50% + ${(leftPanelWidth - rightPanelWidth) / 2 + 5}px)`
  })()

  const getAction = (id: string): ActionState => {
    return actionState[id] ?? { visible: true }
  }

  const toggleVisibility = (id: string) => {
    setActionState((prev) => {
      const cur = prev[id] ?? { visible: true }
      const next = { ...prev, [id]: { ...cur, visible: !cur.visible } }
      saveActionState(next)
      return next
    })
  }

  const sensors = useSensors(useSensor(CmdPointerSensor))

  const orderedIds = (() => {
    const stored = actionOrder.length > 0 ? actionOrder : []
    const allDefault = ["history", "download", "theme", ...quickActions.map((a) => a.id)]
    if (stored.length === 0) return allDefault
    return computeOrderedIds(stored, quickActions)
  })()

  function computeOrderedIds(order: string[], actions: QuickAction[]): string[] {
    const allDefault = ["history", "download", "theme", ...actions.map((a) => a.id)]
    const allItems = new Set(allDefault)
    const maxSeparators = allDefault.length - 1
    const result: string[] = []
    const seen = new Set<string>()
    let separatorCount = 0
    for (const id of order) {
      if (seen.has(id)) continue
      if (isSeparator(id)) {
        if (separatorCount < maxSeparators) {
          seen.add(id)
          result.push(id)
          separatorCount++
        }
      } else if (allItems.has(id)) {
        seen.add(id)
        result.push(id)
      }
    }
    for (const id of allDefault) {
      if (seen.has(id)) continue
      seen.add(id)
      result.push(id)
    }
    return result
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const fromId = String(active.id)
    const toId = String(over.id)
    setActionOrder((prev) => {
      const currentOrder = prev.length > 0 ? prev : ["history", "download", "theme", ...quickActions.map((a) => a.id)]
      const ordered = computeOrderedIds(currentOrder, quickActions)
      const fromIdx = ordered.indexOf(fromId)
      const toIdx = ordered.indexOf(toId)
      if (fromIdx === -1 || toIdx === -1) return prev
      const next = [...ordered]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(toIdx, 0, moved)
      return next
    })
  }

  const addSeparator = () => {
    const id = `__separator__${crypto.randomUUID()}`
    setActionOrder((prev) => {
      const currentOrder = prev.length > 0 ? prev : ["history", "download", "theme", ...quickActions.map((a) => a.id)]
      const nonSeparators = currentOrder.filter((id) => !isSeparator(id))
      if (nonSeparators.length <= 1) return prev
      if (currentOrder.filter(isSeparator).length >= nonSeparators.length - 1) return prev
      const next = [...currentOrder]
      next.push(id)
      return next
    })
  }

  const removeSeparator = (sepId: string) => {
    setActionOrder((prev) => prev.filter((id) => id !== sepId))
  }

  const allExtraActions = actionOrder.length > 0
    ? actionOrder.map((id) => quickActions.find((a) => a.id === id)).filter(Boolean) as QuickAction[]
    : quickActions

  return (
    <IconContext.Provider value={{ weight: "regular" }}>
    <Menubar className="rounded-none border-none px-2 hidden md:flex relative">
      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => onNewDraft()}>
            <PlusIcon className="size-4" />
            New Document
            <MenubarShortcut>{modDisplay("Cmd+Alt+N")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={() => onNewFromTemplate?.()}>
            <SquaresFourIcon className="size-4" />
            New from Template…
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>
              Open Document…
              <MenubarShortcut>{modDisplay("Cmd+Alt+O")}</MenubarShortcut>
            </MenubarSubTrigger>
            <MenubarSubContent>
              {recentDrafts.length === 0 ? (
                <MenubarItem disabled>No recent documents</MenubarItem>
              ) : (
                recentDrafts.slice(0, 10).map((d) => (
                  <div key={d.id} className="group flex items-center rounded-md focus:bg-accent focus:text-accent-foreground has-[>.delete-btn]:focus:bg-transparent">
                    <MenubarItem onClick={() => onOpenDraft(d.id)} className="flex-1 min-w-0">
                      <span className="truncate">{d.title}</span>
                    </MenubarItem>
                    <button type="button"
                      className="delete-btn flex items-center justify-center size-7 rounded-md opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all shrink-0 mr-0.5"
                      onClick={(e) => { e.stopPropagation(); onDeleteDraft(d.id) }}
                      title="Delete document"
                    >
                      <TrashIcon className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem onClick={onSave}>
            <FloppyDiskIcon className="size-4" />
            Save
            <MenubarShortcut>{modDisplay("Cmd+S")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={() => onSaveAsTemplate?.()}>
            <BookIcon className="size-4" />
            Save as Template…
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>
              <UploadIcon className="size-4" />
              Import…
            </MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarItem onClick={onImportUnderleaf}>
                <UploadIcon className="size-4" />
                Import .underleaf
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={onImportPdf}>
                <FileTextIcon className="size-4" />
                Import PDF
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={onImportDocx}>
                <FileTextIcon className="size-4" />
                Import Word
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled className="text-muted-foreground text-xs">
                PDF import extracts plain text only
              </MenubarItem>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSeparator />
          <MenubarItem onClick={onCompile} disabled={compilePending}>
            <PlayIcon className="size-4" />
            {isUploadingImages ? "Uploading images..." : "Compile PDF"}
            <MenubarShortcut>{modDisplay("Cmd+Enter")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onDownload} disabled={compilePending}>
            <DownloadSimpleIcon className="size-4" />
            {isUploadingImages ? "Uploading images..." : "Download PDF"}
            <MenubarShortcut>{modDisplay("Cmd+Shift+Enter")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>
              <DownloadSimpleIcon className="size-4" />
              Export…
            </MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarItem onClick={onExportUnderleaf}>
                <DownloadSimpleIcon className="size-4" />
                Export as .underleaf
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={onExportDocx}>
                <FileTextIcon className="size-4" />
                Export as Word
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onClick={onExportMarkdown}>
                <FileTextIcon className="size-4" />
                Export as Markdown
              </MenubarItem>
              <MenubarItem onClick={onExportHtml}>
                <FileTextIcon className="size-4" />
                Export as HTML
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem disabled className="text-muted-foreground text-xs">
                Word export may differ from PDF layout
              </MenubarItem>
            </MenubarSubContent>
          </MenubarSub>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onUndo} disabled={!canUndo}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Undo
            <MenubarShortcut>{modDisplay("Cmd+Z")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onRedo} disabled={!canRedo}>
            <ArrowClockwiseIcon className="size-4" />
            Redo
            <MenubarShortcut>{modDisplay("Cmd+Shift+Z")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onOpenVersionHistory}>
            <ClockCounterClockwiseIcon className="size-4" />
            Version History
            <MenubarShortcut>{modDisplay("Cmd+Alt+Y")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onStartSelection}>
            <SquareIcon className="size-4" />
            Select
          </MenubarItem>
          <MenubarItem onClick={onSelectAll}>
            <CheckSquareIcon className="size-4" />
            Select All
            <MenubarShortcut>{modDisplay("Cmd+A")}</MenubarShortcut>
          </MenubarItem>
          {selectionMode && (
            <>
              <MenubarSeparator />
              <MenubarItem onClick={onDeselectAll}>
                <CheckIcon className="size-4" />
                Done
              </MenubarItem>
              {checkedCount > 0 && (
                <>
                  <MenubarItem onClick={onDeselectAll}>
                    <SquareIcon className="size-4" />
                    Deselect All
                  </MenubarItem>
                  <MenubarItem onClick={onDeleteSelected}>
                    <TrashIcon className="size-4" />
                    Delete Selected ({checkedCount})
                  </MenubarItem>
                </>
              )}
            </>
          )}
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">View</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            <MenubarRadioGroup value={theme} onValueChange={(v) => setTheme(v as "light" | "dark" | "system")}>
              <MenubarRadioItem value="light"><SunIcon className="size-4" /> Light</MenubarRadioItem>
              <MenubarRadioItem value="dark"><MoonIcon className="size-4" /> Dark</MenubarRadioItem>
              <MenubarRadioItem value="system"><MonitorIcon className="size-4" /> System</MenubarRadioItem>
            </MenubarRadioGroup>
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={pdfOptions.showSourceTab ?? false} onCheckedChange={(show) => { Analytics.sourceViewToggled(show); setPdfOptions((p) => ({ ...p, showSourceTab: show })) }}>
            Show Source Tab
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.showAgentTab ?? true} onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, showAgentTab: show }))}>
            Show AI Agent Tab
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={showBlockDock} onCheckedChange={setShowBlockDock}>
            Show Block Toolbar
          </MenubarCheckboxItem>
          {quickActions.length > 0 && (
            <>
              <MenubarSeparator />
              {quickActions.map((action) => (
                <MenubarItem key={action.id} onClick={action.onClick}>
                  {action.icon}
                  {action.label}
                </MenubarItem>
              ))}
              <MenubarSeparator />
              <MenubarSub>
                <MenubarSubTrigger>Quick Actions…</MenubarSubTrigger>
                <MenubarSubContent>
                  {BUILTIN_ACTIONS.map((id) => {
                    const labels: Record<string, string> = { history: "Version History", download: "Download", theme: "Theme" }
                    const state = getAction(id)
                    return (
                      <MenubarCheckboxItem key={id} checked={state.visible} onCheckedChange={() => toggleVisibility(id)}>
                        {labels[id]}
                      </MenubarCheckboxItem>
                    )
                  })}
                  {BUILTIN_ACTIONS.length > 0 && allExtraActions.length > 0 && <MenubarSeparator />}
                  <MenubarItem disabled className="text-xs text-muted-foreground">
                    Hold {modDisplay("Cmd")} and drag toolbar buttons to reorder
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
                      </div>
                    )
                  })}
                  <MenubarSeparator />
                  <MenubarItem onClick={addSeparator} disabled={orderedIds.filter(isSeparator).length >= orderedIds.filter((id) => !isSeparator(id)).length - 1}>
                    <div className="w-px h-4 bg-border shrink-0" />
                    <span className="ml-2">Add Separator</span>
                  </MenubarItem>
                  {orderedIds.filter(isSeparator).map((sepId) => (
                    <MenubarItem key={sepId} onClick={() => removeSeparator(sepId)}>
                      Remove Separator
                    </MenubarItem>
                  ))}
                </MenubarSubContent>
              </MenubarSub>
            </>
          )}
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">Insert</MenubarTrigger>
        <MenubarContent>
          <MenubarGroup>
            {structureBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className={cn("size-4", showBlockIconColors ? (blockColors[b.type] ?? "") : "")} />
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
                  <Icon className={cn("size-4", showBlockIconColors ? (blockColors[b.type] ?? "") : "")} />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarGroup>
            {layoutBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className={cn("size-4", showBlockIconColors ? (blockColors[b.type] ?? "") : "")} />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
          <MenubarSeparator />
          <MenubarGroup>
            {resumeBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className={cn("size-4", showBlockIconColors ? (blockColors[b.type] ?? "") : "")} />
                  {b.label}
                </MenubarItem>
              )
            })}
          </MenubarGroup>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">Document</MenubarTrigger>
        <MenubarContent className="min-w-56">
          <MenubarCheckboxItem checked={pdfOptions.pageNumbers ?? true} onCheckedChange={(show) => { Analytics.pdfOptionChanged("pageNumbers", show); setPdfOptions((p) => ({ ...p, pageNumbers: show })) }}>
            Page Numbers
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.header ?? false} onCheckedChange={(show) => { Analytics.pdfOptionChanged("header", show); setPdfOptions((p) => ({ ...p, header: show })) }}>
            Header
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.footer ?? true} onCheckedChange={(show) => { Analytics.pdfOptionChanged("footer", show); setPdfOptions((p) => ({ ...p, footer: show })) }}>
            Footer
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.syntaxHighlighting ?? true} onCheckedChange={(show) => { Analytics.pdfOptionChanged("syntaxHighlighting", show); setPdfOptions((p) => ({ ...p, syntaxHighlighting: show })) }}>
            Syntax Highlighting
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.lineNumbers ?? false} onCheckedChange={(show) => { Analytics.pdfOptionChanged("lineNumbers", show); setPdfOptions((p) => ({ ...p, lineNumbers: show })) }}>
            Code Line Numbers
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pdfOptions.pinchToResize ?? true} onCheckedChange={(show) => { Analytics.pdfOptionChanged("pinchToResize", show); setPdfOptions((p) => ({ ...p, pinchToResize: show })) }}>
            Pinch to Resize
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={pdfOptions.enforceMandatory ?? false} onCheckedChange={(show) => { Analytics.pdfOptionChanged("enforceMandatory", show); setPdfOptions((p) => ({ ...p, enforceMandatory: show })) }}>
            Enforce Mandatory Fields
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>Page Margins</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={pdfOptions.margin ?? "normal"} onValueChange={(v) => { Analytics.pdfOptionChanged("margin", v); setPdfOptions((p) => ({ ...p, margin: v as any })) }}>
                <MenubarRadioItem value="compact">Compact (1.5cm)</MenubarRadioItem>
                <MenubarRadioItem value="normal">Normal (2.5cm)</MenubarRadioItem>
                <MenubarRadioItem value="wide">Wide (3.5cm)</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSub>
            <MenubarSubTrigger>Paper Size</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={pdfOptions.paperSize ?? "a4"} onValueChange={(v) => { Analytics.pdfOptionChanged("paperSize", v); setPdfOptions((p) => ({ ...p, paperSize: v as any })) }}>
                <MenubarRadioItem value="a4">A4</MenubarRadioItem>
                <MenubarRadioItem value="us-letter">US Letter</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>

        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">Privacy</MenubarTrigger>
        <MenubarContent>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/privacy", "_self")}>
            <ShieldIcon className="size-4" />
            Privacy Policy
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">Help</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={() => window.open("/help", "_self")}>
            <ArrowSquareOutIcon className="size-4" />
            Help Center
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/help/getting-started", "_self")}>
            <BookIcon className="size-4" />
            Getting Started
          </MenubarItem>
          <MenubarItem onClick={() => window.open("/help/block-types", "_self")}>
            <FileTextIcon className="size-4" />
            Block Types Guide
          </MenubarItem>
          <MenubarItem onClick={() => window.open("/help/keyboard-shortcuts", "_self")}>
            <KeyboardIcon className="size-4" />
            Keyboard Shortcuts
          </MenubarItem>
          <MenubarItem onClick={() => window.open("/help/tips", "_self")}>
            <LightbulbIcon className="size-4" />
            Tips &amp; Tricks
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/help/about", "_self")}>
            <QuestionIcon className="size-4" />
            About Underleaf
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={() => window.open("/privacy", "_self")}>
            <ShieldIcon className="size-4" />
            Privacy Policy
          </MenubarItem>
        </MenubarContent>
      </MenubarMenu>

      <div className="absolute -translate-x-1/2 top-1/2 -translate-y-1/2 max-w-sm w-full pointer-events-auto flex justify-center z-10 transition-all duration-200" style={titleLeft ? { left: titleLeft } : undefined}>
        <Input
          value={title || ""}
          onChange={(e) => setTitle(e.target.value.slice(0, 100))}
          placeholder="Document title"
          className="text-sm font-semibold text-center border-none bg-transparent dark:bg-transparent hover:bg-muted/40 dark:hover:bg-transparent focus:bg-background dark:focus:bg-transparent focus:ring-1 focus:ring-ring/40 transition-colors h-7 px-2 py-0 shadow-none truncate max-w-xs"
        />
      </div>

      <div className="ml-auto flex items-center gap-0">
        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragEnd={handleDragEnd}>
          <SortableContext items={orderedIds} strategy={horizontalListSortingStrategy}>
            {orderedIds.map((id) => {
              const state = getAction(id)
              if (!state.visible) return null

              if (isSeparator(id)) {
                return (
                  <ToolbarButton key={id} id={id} isSep />
                )
              }

              if (id === "theme") {
                return (
                  <ToolbarButton key={id} id={id} isTheme />
                )
              }

              let icon: ReactNode
              let label: string
              let onClick: () => void
              let disabled: boolean | undefined
              let isActive: boolean | undefined

              if (id === "history") {
                icon = <ClockCounterClockwiseIcon className="size-4" />
                label = "Version History"
                onClick = onOpenVersionHistory
              } else if (id === "download") {
                icon = <DownloadSimpleIcon className="size-4" />
                label = isUploadingImages ? "Uploading images..." : compilePendingProp ? "Compiling..." : `Download PDF (${modDisplay("Cmd+Shift+Enter")})`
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
                <ToolbarButton key={id} id={id} icon={icon} label={label} onClick={onClick} disabled={disabled} isActive={isActive} />
              )
            })}
          </SortableContext>
        </DndContext>

        <AuthToolbarButton />
      </div>
    </Menubar>
    </IconContext.Provider>
  )
}
