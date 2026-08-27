import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  TrashIcon,
  ArrowsClockwiseIcon,
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  ArticleIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  QuotesIcon,
  CodeIcon,
  SigmaIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BlockPickerContent } from "@/components/block-picker-popover"
import { InlineAiActions, InlineStructuredAi, MathInlineAi, MermaidInlineAi } from "@/components/inline-ai"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

export const UNIFIED_BLOCK_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(["heading", "paragraph", "section", "blockquote", "callout", "definition", "list", "contact", "experience", "education", "project", "bibliography", "image", "code", "table", "barchart", "math", "mermaid", "appendix", "hr", "pagebreak", "drawing", "shape", "footnote", "ref"])

const BlockSettingsContext = createContext<((node: ReactNode | null) => void) | null>(null)
const BlockAiContext = createContext<((targets: BlockAiTarget[] | null) => void) | null>(null)

export function InsertBlockPicker({ ariaLabel, className, children, onInsert }: {
  ariaLabel: string
  className?: string
  children: ReactNode
  onInsert: (type: BlockType) => void
}) {
  const [open, setOpen] = useState(false)
  const pinnedTypes = useEditorUIStore((s) => s.pinnedBlockTypes)
  const onTogglePin = useEditorUIStore((s) => s.togglePinnedType)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className={className} aria-label={ariaLabel}>{children}</Button>} />
      <PopoverContent align="start" className="w-56 max-h-[70vh] overflow-y-auto p-2 pb-3" sideOffset={6}>
        <BlockPickerContent onAdd={onInsert} onClose={() => setOpen(false)} pinnedTypes={pinnedTypes} onTogglePin={onTogglePin} />
      </PopoverContent>
    </Popover>
  )
}

/**
 * Rendered inside a block editor to contribute sections to the block's
 * floating settings popover (opened from the gutter). Outside a BlockShell
 * (standalone renders, tests) it falls back to rendering its content inline.
 */
export function BlockSettings({ children }: { children: ReactNode }) {
  const register = useContext(BlockSettingsContext)
  const standalone = register === null
  useEffect(() => {
    if (standalone) return
    register!(children)
    return () => register!(null)
  }, [register, children, standalone])
  if (standalone) return <div className="space-y-4 py-2">{children}</div>
  return null
}

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</p>
      {children}
    </div>
  )
}

export function SettingsRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <div className="flex min-w-0 items-center justify-end gap-1">{children}</div>
    </div>
  )
}

export interface BlockAiTargetText {
  id: string
  label: string
  kind: "text"
  props: ComponentProps<typeof InlineAiActions>
}

export interface BlockAiTargetMath {
  id: string
  label: string
  kind: "math"
  props: ComponentProps<typeof MathInlineAi>
}

export interface BlockAiTargetMermaid {
  id: string
  label: string
  kind: "mermaid"
  props: ComponentProps<typeof MermaidInlineAi>
}

export interface BlockAiTargetStructured {
  id: string
  label: string
  kind: "structured"
  props: ComponentProps<typeof InlineStructuredAi>
}

export type BlockAiTarget =
  | BlockAiTargetText
  | BlockAiTargetMath
  | BlockAiTargetMermaid
  | BlockAiTargetStructured

function AiPanelRenderer({ target }: { target: BlockAiTarget }) {
  switch (target.kind) {
    case "text":
      return <InlineAiActions {...target.props} />
    case "math":
      return <MathInlineAi {...target.props} />
    case "mermaid":
      return <MermaidInlineAi {...target.props} />
    case "structured":
      return <InlineStructuredAi {...target.props} />
  }
}

/**
 * Registers the block's inline AI targets. Inside a BlockShell a sparkle
 * button appears in the gutter; clicking it opens a floating panel with the
 * registered targets (presets, prompt, diff review). Outside a BlockShell
 * (standalone renders, tests) the target panels render inline instead.
 */
export function BlockAiRegister({ targets }: { targets: BlockAiTarget[] }) {
  const register = useContext(BlockAiContext)
  const standalone = register === null
  useEffect(() => {
    if (standalone) return
    register(targets)
    return () => register(null)
  }, [register, targets, standalone])
  if (standalone) {
    return <div className="space-y-2">{targets.map((target) => <AiPanelRenderer key={target.id} target={target} />)}</div>
  }
  return null
}

export interface BlockShellProps {
  id: string
  title: string
  index: number
  count: number
  active?: boolean
  disabled?: boolean
  menuOpen: boolean
  onMenuOpenChange: (blockId: string | null) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  onTransform?: (blockId: string, newType: BlockType, initialData?: Record<string, unknown>) => void
  /** Click on the block body (not its chrome): activates it in the outline. */
  onSelect?: (blockId: string) => void
  rowRef?: (element: HTMLElement | null) => void
  className?: string
  children: ReactNode
}

export function BlockShell({
  id,
  title,
  index,
  count,
  active = false,
  disabled,
  menuOpen,
  onMenuOpenChange,
  onMove,
  onDuplicate,
  onDelete,
  onInsertAfter,
  onTransform,
  onSelect,
  rowRef,
  className,
  children,
}: BlockShellProps) {
  const settingsRef = useRef<ReactNode | null>(null)
  const [hasSettings, setHasSettings] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const settingsOpenRef = useRef(settingsOpen)
  settingsOpenRef.current = settingsOpen
  const registerSettings = useCallback((node: ReactNode | null) => {
    const wasNull = settingsRef.current === null
    settingsRef.current = node
    if (wasNull !== (node === null)) setHasSettings(node !== null)
    else if (settingsOpenRef.current) setSettingsVersion((v) => v + 1)
  }, [])

  const aiTargetsRef = useRef<BlockAiTarget[]>([])
  const [hasAi, setHasAi] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiVersion, setAiVersion] = useState(0)
  const [aiSelectedTarget, setAiSelectedTarget] = useState("")
  const aiOpenRef = useRef(aiOpen)
  aiOpenRef.current = aiOpen
  const registerAiTargets = useCallback((targets: BlockAiTarget[] | null) => {
    const list = targets ?? []
    const wasEmpty = aiTargetsRef.current.length === 0
    const isEmpty = list.length === 0
    aiTargetsRef.current = list
    if (wasEmpty !== isEmpty) setHasAi(!isEmpty)
    else if (aiOpenRef.current) setAiVersion((v) => v + 1)
  }, [])

  // On desktop the settings/AI popovers open from their own gutter triggers.
  // On mobile those triggers are hidden, so the popovers instead anchor to the
  // ⋮ actions button the user just interacted with (captured on pointerdown).
  const desktopTriggerRef = useRef<HTMLButtonElement | null>(null)
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null)
  const articleRef = useRef<HTMLElement | null>(null)
  const pointerAnchorRef = useRef<Element | null>(null)
  const pickAnchor = useCallback((): Element | null => {
    if (pointerAnchorRef.current && pointerAnchorRef.current.isConnected && (pointerAnchorRef.current as HTMLElement).offsetParent !== null) {
      return pointerAnchorRef.current
    }
    if (desktopTriggerRef.current && desktopTriggerRef.current.isConnected && desktopTriggerRef.current.offsetParent !== null) {
      return desktopTriggerRef.current
    }
    if (mobileTriggerRef.current && mobileTriggerRef.current.isConnected && mobileTriggerRef.current.offsetParent !== null) {
      return mobileTriggerRef.current
    }
    if (articleRef.current && articleRef.current.isConnected) {
      return articleRef.current
    }
    return null
  }, [])
  const capturePointer = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    pointerAnchorRef.current = event.currentTarget
  }, [])

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  const aiTargets = aiTargetsRef.current
  const activeAiTarget = aiTargets.find((target) => target.id === aiSelectedTarget) ?? aiTargets[0]

  const menuContent = (
    <>
      {onTransform && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <ArrowsClockwiseIcon className="size-4" />Turn into
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-44">
            <DropdownMenuItem onClick={() => onTransform(id, "paragraph")}>
              <ArticleIcon className="size-4" />Text
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "heading", { level: 1 })}>
              <TextHOneIcon className="size-4" />Heading 1
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "heading", { level: 2 })}>
              <TextHTwoIcon className="size-4" />Heading 2
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "heading", { level: 3 })}>
              <TextHThreeIcon className="size-4" />Heading 3
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "list", { ordered: false, items: [""] })}>
              <ListBulletsIcon className="size-4" />Bullet list
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "list", { ordered: true, items: [""] })}>
              <ListNumbersIcon className="size-4" />Numbered list
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "blockquote", { quote: "" })}>
              <QuotesIcon className="size-4" />Quote
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "callout", { content: "", variant: "info" })}>
              <WarningIcon className="size-4" />Callout
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "code", { language: "python", code: "" })}>
              <CodeIcon className="size-4" />Code block
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onTransform(id, "math", { equation: "", isBlock: true })}>
              <SigmaIcon className="size-4" />Math equation
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {hasSettings && (
        <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
          <SlidersHorizontalIcon className="size-4" />Settings…
        </DropdownMenuItem>
      )}
      {hasAi && (
        <DropdownMenuItem onClick={() => setAiOpen(true)}>
          <SparkleIcon className="size-4" />AI…
        </DropdownMenuItem>
      )}
      {(hasSettings || hasAi || onTransform) && <DropdownMenuSeparator />}
      <DropdownMenuItem disabled={index === 0} onClick={() => onMove(id, -1)}><ArrowUpIcon className="size-4" />Move up</DropdownMenuItem>
      <DropdownMenuItem disabled={index === count - 1} onClick={() => onMove(id, 1)}><ArrowDownIcon className="size-4" />Move down</DropdownMenuItem>
      <DropdownMenuItem onClick={() => onDuplicate(id)}><CopyIcon className="size-4" />Duplicate</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => onDelete(id)}><TrashIcon className="size-4" />Delete</DropdownMenuItem>
    </>
  )

  return (
    <BlockSettingsContext.Provider value={registerSettings}>
      <BlockAiContext.Provider value={registerAiTargets}>
        <article
          ref={(element) => {
            articleRef.current = element
            setNodeRef(element)
            rowRef?.(element)
          }}
          data-canvas-block-id={id}
          data-active={active || undefined}
          onClick={(event) => {
            if (!onSelect) return
            const target = event.target instanceof Element ? event.target.closest("button, a") : null
            if (target) return
            onSelect(id)
          }}
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
              event.preventDefault()
              onInsertAfter(id, "paragraph")
              return
            }
            if ((event.key === "Backspace" || event.key === "Delete") && !event.shiftKey) {
              event.preventDefault()
              onDelete(id)
              return
            }
          }}
          style={{ transform: CSS.Transform.toString(transform), transition }}
          className={cn(
            "group/canvas-block relative rounded-lg py-1 px-1 transition-colors outline-none w-full min-w-0",
            "hover:bg-muted/15",
            active && "bg-muted/20",
            disabled && "opacity-55",
            isDragging && "z-20 bg-background shadow-lg ring-1 ring-border opacity-90",
            className,
          )}
        >
          {/* Desktop gutter: 2 consolidated controls (+ to insert, 6-dots for drag & context menu) outside block area */}
          <div className="absolute -left-8 top-1 hidden flex-row items-center gap-0.5 transition-opacity md:flex md:opacity-0 md:group-focus-within/canvas-block:opacity-100 md:group-hover/canvas-block:opacity-100">
            <InsertBlockPicker
              ariaLabel={`Insert block after ${title}`}
              className="size-5.5 p-0 text-muted-foreground/70 hover:text-foreground hover:bg-muted rounded-md"
              onInsert={(type) => onInsertAfter(id, type)}
            >
              <PlusIcon className="size-3.5" />
            </InsertBlockPicker>
            <DropdownMenu open={menuOpen} onOpenChange={(open) => onMenuOpenChange(open ? id : null)}>
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={desktopTriggerRef}
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Actions for ${title}, block ${index + 1} of ${count}`}
                    className={cn("size-5.5 p-0 text-muted-foreground/70 hover:text-foreground hover:bg-muted rounded-md", isDragging ? "cursor-grabbing" : "cursor-grab")}
                    onPointerDown={capturePointer}
                    {...attributes}
                    {...listeners}
                  >
                    <DotsSixVerticalIcon className="size-3.5" />
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-48">
                {menuContent}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {hasAi && (
            <Popover open={aiOpen} onOpenChange={setAiOpen}>
              <PopoverContent
                anchor={pickAnchor}
                align="start"
                sideOffset={6}
                className="w-80 max-w-[90vw] rounded-xl border border-border/80 bg-popover p-2 text-popover-foreground shadow-lg shadow-black/10 motion-reduce:animate-none motion-reduce:transition-none"
                data-ai-revision={aiVersion}
              >
                {activeAiTarget && (
                  <div className="space-y-1.5">
                    {aiTargets.length > 1 && (
                      <div className="flex items-center gap-1">
                        {aiTargets.map((target) => (
                          <button
                            key={target.id}
                            type="button"
                            onClick={() => setAiSelectedTarget(target.id)}
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                              target.id === activeAiTarget.id
                                ? "bg-secondary text-secondary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {target.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <AiPanelRenderer target={activeAiTarget} />
                  </div>
                )}
              </PopoverContent>
            </Popover>
          )}

          {hasSettings && (
            <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
              <PopoverContent
                anchor={pickAnchor}
                align="start"
                sideOffset={6}
                className="w-64 space-y-4 p-3 text-sm"
                key={settingsVersion}
              >
                {settingsRef.current}
              </PopoverContent>
            </Popover>
          )}

          {children}

          {/* Mobile: no drag; actions + insert live under the block instead of overlaying content. */}
          <div className="mt-2 flex items-center justify-center gap-1 md:hidden">
            <DropdownMenu open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={mobileTriggerRef}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Actions for ${title}, block ${index + 1} of ${count}`}
                    onPointerDown={capturePointer}
                  >
                    <DotsSixVerticalIcon className="size-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-44">
                {menuContent}
              </DropdownMenuContent>
            </DropdownMenu>
            <InsertBlockPicker
              ariaLabel={`Add block below ${title}`}
              className="gap-1"
              onInsert={(type) => onInsertAfter(id, type)}
            >
              <PlusIcon className="size-3" />Add below
            </InsertBlockPicker>
          </div>
        </article>
      </BlockAiContext.Provider>
    </BlockSettingsContext.Provider>
  )
}
