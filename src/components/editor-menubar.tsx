import { useState, useCallback, useMemo, type ReactNode } from "react"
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
import { BookIcon, FileTextIcon, CodeIcon, ImageIcon, QuestionIcon, TableIcon, ListIcon, BookmarkIcon, MinusIcon, ArrowLineDownIcon, SigmaIcon, ChartBarHorizontalIcon, WarningIcon, QuotesIcon, BookOpenIcon, UserIcon, BriefcaseIcon, GraduationCapIcon, GitBranchIcon, PlayIcon, DownloadSimpleIcon, ClockCounterClockwiseIcon, FloppyDiskIcon, ArrowCounterClockwiseIcon, ArrowClockwiseIcon, SunIcon, MoonIcon, MonitorIcon, PlusIcon, ArrowSquareOutIcon, KeyboardIcon, ShieldIcon, LightbulbIcon, SignInIcon, TrashIcon, UploadIcon, SquaresFourIcon, CheckSquareIcon, SquareIcon, CheckIcon, IconContext, ShareNetworkIcon, RowsIcon, ListBulletsIcon, NumberCircleOneIcon, LinkIcon, BookOpenTextIcon } from "@phosphor-icons/react"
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
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ModeToggle } from "@/components/mode-toggle"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useTheme } from "@/lib/theme-provider"
import { useAuth } from "@/lib/auth"
import { AccountSettings } from "@/components/account-settings"
import { WaitlistDialog } from "@/components/waitlist-dialog"
import { usePrivacySettings } from "@/lib/use-privacy-settings"
import type { DraftMeta } from "@/lib/draft-storage"
import type { BlockType } from "@/types/block"

interface ActionState {
  visible: boolean
}

function isSeparator(id: string) {
  return id.startsWith("__separator__")
}

function loadActionState(): Record<string, ActionState> {
  return {}
}

function saveActionState(_state: Record<string, ActionState>) {
}

function loadActionOrder(): string[] {
  try {
    const raw = localStorage.getItem("underleaf-quick-actions-order")
    if (raw) return JSON.parse(raw)
  } catch {}
  return []
}

function saveActionOrder(order: string[]) {
  localStorage.setItem("underleaf-quick-actions-order", JSON.stringify(order))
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
  title?: string
  onTitleChange?: (title: string) => void
  recentDrafts: DraftMeta[]
  canUndo: boolean
  canRedo: boolean
  showSourceTab: boolean
  showAgentTab: boolean
  pageNumbers: boolean
  header: boolean
  footer: boolean
  syntaxHighlighting: boolean
  lineNumbers: boolean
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
  onImportUnderleaf: () => void
  onImportPdf: () => void
  onImportDocx: () => void
  onExportUnderleaf: () => void
  onOpenVersionHistory: () => void
  onShowSourceTabChange: (show: boolean) => void
  onShowAgentTabChange: (show: boolean) => void
  onPageNumbersChange: (show: boolean) => void
  onHeaderChange: (show: boolean) => void
  onFooterChange: (show: boolean) => void
  onSyntaxHighlightingChange: (show: boolean) => void
  onLineNumbersChange: (show: boolean) => void
  onAddBlock: (type: BlockType) => void
  selectionMode?: boolean
  checkedCount?: number
  totalCount?: number
  onSelectAll?: () => void
  onDeselectAll?: () => void
  onDeleteSelected?: () => void
  onStartSelection?: () => void
  quickActions?: QuickAction[]
  enforceMandatory?: boolean
  margin?: string
  paperSize?: string
  pinchToResize?: boolean
  onEnforceMandatoryChange?: (show: boolean) => void
  onMarginChange?: (margin: string) => void
  onPaperSizeChange?: (paperSize: string) => void
  onPinchToResizeChange?: (show: boolean) => void
  showBlockDock?: boolean
  onShowBlockDockChange?: (show: boolean) => void
  leftPanelWidth?: number
  rightPanelWidth?: number
  permission?: string
  onShare?: () => void
  sharedByOwner?: { id: string; name: string | null; email: string; avatarUrl: string | null } | null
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
          <TooltipTrigger>
            <Button variant="ghost" size="icon-sm" onClick={onClick} disabled={disabled} className={isActive ? "bg-accent" : undefined} data-cuelume-press={id === "agent" ? "sparkle" : ""}>
              {icon}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function AuthToolbarButton() {
  const { user, loading } = useAuth()
  const [showWaitlistDialog, setShowWaitlistDialog] = useState(false)

  if (loading) return null

  if (!user) {
    return (
      <>
        <Tooltip>
          <TooltipTrigger>
            <Button variant="ghost" size="icon-sm" onClick={() => { Analytics.waitlistClicked("menubar"); setShowWaitlistDialog(true) }}>
              <SignInIcon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Join the waitlist</TooltipContent>
        </Tooltip>
        <WaitlistDialog
          open={showWaitlistDialog}
          onOpenChange={setShowWaitlistDialog}
          feature="AI Agent"
          source="menubar"
        />
      </>
    )
  }

  return (
    <AccountSettings>
      <Tooltip>
        <TooltipTrigger>
          <Button variant="ghost" size="icon-sm" className="rounded-full">
            <Avatar className="size-5">
              {user.avatar_url ? (
                <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
              ) : (
                <AvatarFallback className="text-[10px]">{user.email.charAt(0).toUpperCase()}</AvatarFallback>
              )}
            </Avatar>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Account</TooltipContent>
      </Tooltip>
    </AccountSettings>
  )
}

export function EditorMenubar({
  title,
  onTitleChange,
  recentDrafts,
  canUndo,
  canRedo,
  showSourceTab,
  showAgentTab,
  pageNumbers,
  header,
  footer,
  syntaxHighlighting,
  lineNumbers,
  compilePending,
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
  onImportUnderleaf,
  onImportPdf,
  onImportDocx,
  onExportUnderleaf,
  onOpenVersionHistory,
  onShowSourceTabChange,
  onShowAgentTabChange,
  onPageNumbersChange,
  onHeaderChange,
  onFooterChange,
  onSyntaxHighlightingChange,
  onLineNumbersChange,
  onAddBlock,
  selectionMode,
  checkedCount = 0,
  totalCount: _totalCount,
  onSelectAll = () => {},
  onDeselectAll = () => {},
  onDeleteSelected = () => {},
  onStartSelection = () => {},
  quickActions = [],
  enforceMandatory,
  margin = "normal",
  paperSize = "a4",
  pinchToResize,
  onEnforceMandatoryChange,
  onMarginChange,
  onPaperSizeChange,
  onPinchToResizeChange,
  showBlockDock = true,
  onShowBlockDockChange = () => {},
  leftPanelWidth,
  rightPanelWidth,
  permission = "owner",
  onShare = () => {},
  sharedByOwner = null,
}: EditorMenubarProps) {
  const { theme, setTheme } = useTheme()
  const { user } = useAuth()
  const { draftSync, setDraftSync } = usePrivacySettings()
  const [actionState, setActionState] = useState<Record<string, ActionState>>(() => loadActionState())
  const [actionOrder, setActionOrder] = useState<string[]>(() => loadActionOrder())

  const titleLeft = useMemo(() => {
    if (leftPanelWidth == null || rightPanelWidth == null) return undefined
    return `calc(50% + ${(leftPanelWidth - rightPanelWidth) / 2 + 5}px)`
  }, [leftPanelWidth, rightPanelWidth])

  const getAction = useCallback((id: string): ActionState => {
    return actionState[id] ?? { visible: true }
  }, [actionState])

  const toggleVisibility = useCallback((id: string) => {
    setActionState((prev) => {
      const cur = prev[id] ?? { visible: true }
      const next = { ...prev, [id]: { ...cur, visible: !cur.visible } }
      saveActionState(next)
      return next
    })
  }, [])

  const sensors = useSensors(useSensor(CmdPointerSensor))

  const orderedIds = useMemo(() => {
    const stored = actionOrder.length > 0 ? actionOrder : []
    const allDefault = ["history", "download", "theme", ...quickActions.map((a) => a.id)]
    if (stored.length === 0) return allDefault
    return computeOrderedIds(stored, quickActions)
  }, [actionOrder, quickActions])

  function computeOrderedIds(order: string[], actions: QuickAction[]): string[] {
    const allDefault = ["history", "download", "theme", ...actions.map((a) => a.id)]
    const allItems = new Set(allDefault)
    const maxSeparators = allDefault.length - 1
    const result: string[] = []
    let separatorCount = 0
    for (const id of order) {
      if (isSeparator(id)) {
        if (separatorCount < maxSeparators && !result.includes(id)) {
          result.push(id)
          separatorCount++
        }
      } else if (allItems.has(id) && !result.includes(id)) {
        result.push(id)
      }
    }
    for (const id of allDefault) {
      if (!result.includes(id)) {
        result.push(id)
      }
    }
    return result
  }

  const handleDragEnd = useCallback((event: DragEndEvent) => {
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
      saveActionOrder(next)
      return next
    })
  }, [quickActions])

  const addSeparator = useCallback(() => {
    const id = `__separator__${crypto.randomUUID()}`
    setActionOrder((prev) => {
      const currentOrder = prev.length > 0 ? prev : ["history", "download", "theme", ...quickActions.map((a) => a.id)]
      const nonSeparators = currentOrder.filter((id) => !isSeparator(id))
      if (nonSeparators.length <= 1) return prev
      if (currentOrder.filter(isSeparator).length >= nonSeparators.length - 1) return prev
      const next = [...currentOrder]
      next.push(id)
      saveActionOrder(next)
      return next
    })
  }, [quickActions])

  const removeSeparator = useCallback((sepId: string) => {
    setActionOrder((prev) => {
      const next = prev.filter((id) => id !== sepId)
      saveActionOrder(next)
      return next
    })
  }, [])

  const allExtraActions = actionOrder.length > 0
    ? actionOrder.map((id) => quickActions.find((a) => a.id === id)).filter(Boolean) as QuickAction[]
    : quickActions

  return (
    <IconContext.Provider value={{ weight: "regular" }}>
    <Menubar className="rounded-none border-none px-2 hidden md:flex relative">
      <MenubarMenu>
        <MenubarTrigger data-cuelume-hover="tick">File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onClick={onNewDraft}>
            <PlusIcon className="size-4" />
            New Document
            <MenubarShortcut>{modDisplay("N")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={() => onNewFromTemplate?.()}>
            <SquaresFourIcon className="size-4" />
            New from Template…
          </MenubarItem>
          <MenubarSub>
            <MenubarSubTrigger>Open Document…</MenubarSubTrigger>
            <MenubarSubContent>
              {recentDrafts.length === 0 ? (
                <MenubarItem disabled>No recent documents</MenubarItem>
              ) : (
                recentDrafts.slice(0, 10).map((d) => (
                  <div key={d.id} className="group flex items-center rounded-md focus:bg-accent focus:text-accent-foreground has-[>.delete-btn]:focus:bg-transparent">
                    <MenubarItem onClick={() => onOpenDraft(d.id)} className="flex-1 min-w-0">
                      <span className="truncate">{d.title}</span>
                    </MenubarItem>
                    <button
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
            <MenubarShortcut>{modDisplay("S")}</MenubarShortcut>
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
          <MenubarItem onClick={onCompile}>
            <PlayIcon className="size-4" />
            Compile PDF
            <MenubarShortcut>{modDisplay("⏎")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onDownload}>
            <DownloadSimpleIcon className="size-4" />
            Download PDF
            <MenubarShortcut>{modDisplay("⇧⏎")}</MenubarShortcut>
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
            <MenubarShortcut>{modDisplay("Z")}</MenubarShortcut>
          </MenubarItem>
          <MenubarItem onClick={onRedo} disabled={!canRedo}>
            <ArrowClockwiseIcon className="size-4" />
            Redo
            <MenubarShortcut>{modDisplay("⇧Z")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onOpenVersionHistory}>
            <ClockCounterClockwiseIcon className="size-4" />
            Version History
            <MenubarShortcut>{modDisplay("H")}</MenubarShortcut>
          </MenubarItem>
          <MenubarSeparator />
          <MenubarItem onClick={onStartSelection}>
            <SquareIcon className="size-4" />
            Select
          </MenubarItem>
          <MenubarItem onClick={onSelectAll}>
            <CheckSquareIcon className="size-4" />
            Select All
            <MenubarShortcut>{modDisplay("A")}</MenubarShortcut>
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
          <MenubarCheckboxItem checked={showSourceTab} onCheckedChange={onShowSourceTabChange}>
            Show Source Tab
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={showAgentTab} onCheckedChange={onShowAgentTabChange}>
            Show AI Agent Tab
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={showBlockDock} onCheckedChange={onShowBlockDockChange}>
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
                    Hold {modDisplay("⌘")} and drag toolbar buttons to reorder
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
                      — Remove Separator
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
          <MenubarGroup>
            {layoutBlocks.map((b) => {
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
            {resumeBlocks.map((b) => {
              const Icon = blockIcon[b.type]
              return (
                <MenubarItem key={b.type} onClick={() => onAddBlock(b.type)}>
                  <Icon className="size-4" />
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
          <MenubarCheckboxItem checked={lineNumbers} onCheckedChange={onLineNumbersChange}>
            Code Line Numbers
          </MenubarCheckboxItem>
          <MenubarCheckboxItem checked={pinchToResize ?? false} onCheckedChange={onPinchToResizeChange}>
            Pinch to Resize
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarCheckboxItem checked={enforceMandatory} onCheckedChange={onEnforceMandatoryChange}>
            Enforce Mandatory Fields
          </MenubarCheckboxItem>
          <MenubarSeparator />
          <MenubarSub>
            <MenubarSubTrigger>Page Margins</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={margin} onValueChange={onMarginChange}>
                <MenubarRadioItem value="compact">Compact (1.5cm)</MenubarRadioItem>
                <MenubarRadioItem value="normal">Normal (2.5cm)</MenubarRadioItem>
                <MenubarRadioItem value="wide">Wide (3.5cm)</MenubarRadioItem>
              </MenubarRadioGroup>
            </MenubarSubContent>
          </MenubarSub>
          <MenubarSub>
            <MenubarSubTrigger>Paper Size</MenubarSubTrigger>
            <MenubarSubContent>
              <MenubarRadioGroup value={paperSize} onValueChange={onPaperSizeChange}>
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
          {user && (
            <MenubarCheckboxItem checked={draftSync} onCheckedChange={setDraftSync}>
              Cloud Sync
            </MenubarCheckboxItem>
          )}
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
          onChange={(e) => onTitleChange?.(e.target.value.slice(0, 100))}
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
                label = compilePending ? "Compiling..." : `Download PDF (${modDisplay("⇧⏎")})`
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

        {sharedByOwner && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mr-1 shrink-0">
            <div className="size-5 rounded-full bg-muted flex items-center justify-center">
              <UserIcon className="size-3" />
            </div>
            <span className="hidden md:inline">Shared by {sharedByOwner.name ?? sharedByOwner.email}</span>
          </div>
        )}
        {permission === "owner" && (
          <Tooltip>
            <TooltipTrigger>
              <Button variant="ghost" size="icon-sm" onClick={onShare}>
                <ShareNetworkIcon className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Share</TooltipContent>
          </Tooltip>
        )}
        <AuthToolbarButton />
      </div>
    </Menubar>
    </IconContext.Provider>
  )
}
