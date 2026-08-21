import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BlockPickerContent } from "@/components/block-picker-popover"
import { getOutlineTitle } from "@/lib/document-outline"
import { ActiveBlockActionsProvider } from "@/components/active-block-actions"
import { BarChartBlockPreview, CodeBlockPreview, MathBlockPreview, MermaidBlockPreview, TableBlockPreview } from "@/components/block-previews"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { countDocumentWords } from "@/lib/document-stats"
import { cn } from "@/lib/utils"
import type { BarChartBlockData, Block, BlockType, MermaidTheme, TableBlockData } from "@/types/block"

export interface DocumentCanvasProps {
  blocks: Block[]
  activeBlockId: string | null
  title: string
  onTitleChange: (title: string) => void
  /** Explicit activation (click / keyboard / sidebar): the parent focuses the block editor. */
  onActivate: (blockId: string) => void
  /** Passive activation while scrolling: expands the block without stealing focus. */
  onScrollActivate: (blockId: string) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  onReorder: (activeId: string, overId: string) => void
  onDeleteEmpty: (blockId: string) => void
  onAddFirstBlock: () => void
  renderEditor: (block: Block) => ReactNode
}

function textPreview(block: Block): string {
  const data = block.data as Record<string, unknown>
  const preferredKeys = ["content", "code", "text", "question", "solution", "description", "body", "expression"]
  for (const key of preferredKeys) {
    const value = data[key]
    if (typeof value === "string" && value.trim()) {
      const trimmed = value.trim()
      return trimmed.length > 1_600 ? `${trimmed.slice(0, 1_600)}…` : trimmed
    }
  }
  return ""
}

const BlockPreview = memo(function BlockPreview({ block }: { block: Block }) {
  const data = block.data as Record<string, unknown>
  const preview = textPreview(block)
  const title = getOutlineTitle(block)
  const imageSource = typeof data.preview === "string" && data.preview
    ? data.preview
    : typeof data.imageUrl === "string"
      ? data.imageUrl
      : null

  if (block.type === "hr") return <div className="my-4 h-px bg-border" />
  if (block.type === "pagebreak") {
    return <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.16em] text-muted-foreground"><span className="h-px flex-1 border-t border-dashed" />Page break<span className="h-px flex-1 border-t border-dashed" /></div>
  }
  if (block.type === "image" && imageSource) {
    return (
      <figure className="space-y-2">
        <img src={imageSource} alt={typeof data.alt === "string" ? data.alt : ""} loading="lazy" decoding="async" className="max-h-80 max-w-full rounded-lg object-contain" />
        {typeof data.caption === "string" && data.caption && <figcaption className="text-xs text-muted-foreground">{data.caption}</figcaption>}
      </figure>
    )
  }
  if (block.type === "code") {
    return preview ? <CodeBlockPreview code={preview} /> : <p className="text-sm italic text-muted-foreground">Empty code block</p>
  }
  if (block.type === "math" && typeof data.equation === "string" && data.equation.trim()) {
    return <MathBlockPreview equation={data.equation} isBlock={data.isBlock !== false} />
  }
  if (block.type === "mermaid" && typeof data.source === "string" && data.source.trim()) {
    return <MermaidBlockPreview source={data.source} theme={typeof data.theme === "string" ? data.theme as MermaidTheme : undefined} />
  }
  if (block.type === "barchart") {
    const chartData = block.data as BarChartBlockData
    const hasChartData = (Array.isArray(chartData.labels) && chartData.labels.length > 0)
      || (Array.isArray(chartData.datasets) && chartData.datasets.some((dataset) => Array.isArray(dataset.data) && dataset.data.length > 0))
    if (hasChartData) return <BarChartBlockPreview data={chartData} />
  }
  if (block.type === "table") {
    const tableData = block.data as TableBlockData
    if ((Array.isArray(tableData.headers) && tableData.headers.length > 0) || (Array.isArray(tableData.rows) && tableData.rows.length > 0)) {
      return <TableBlockPreview data={tableData} />
    }
  }
  if (block.type === "blockquote") {
    return <blockquote className="border-l-2 border-foreground/25 pl-4 text-sm italic text-foreground/80 whitespace-pre-wrap">{preview || title}</blockquote>
  }
  if (block.type === "section" || block.type === "appendix") {
    const level = typeof data.level === "number" ? data.level : 1
    return (
      <div className="space-y-2">
        <p className={cn("font-semibold tracking-tight", level <= 1 ? "text-2xl" : level === 2 ? "text-xl" : "text-lg")}>{title}</p>
        <p className={cn("whitespace-pre-wrap text-sm leading-7 text-foreground/80", !preview && "italic text-muted-foreground")}>{preview || "Empty text block — click to write"}</p>
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">{title}</p>
      <p className={cn("whitespace-pre-wrap text-sm leading-6 text-foreground/75", !preview && "text-muted-foreground")}>{preview || `${block.type.charAt(0).toUpperCase()}${block.type.slice(1)} block`}</p>
    </div>
  )
})

function InsertBlockPicker({ ariaLabel, className, children, onInsert }: {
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

interface CanvasBlockRowProps {
  block: Block
  index: number
  count: number
  active: boolean
  menuOpen: boolean
  onMenuOpenChange: (blockId: string | null) => void
  onSelect: (blockId: string) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onDeleteEmpty: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  renderEditor: (block: Block) => ReactNode
  rowRef?: (element: HTMLElement | null) => void
}

function CanvasBlockRow({
  block,
  index,
  count,
  active,
  menuOpen,
  onMenuOpenChange,
  onSelect,
  onMove,
  onDuplicate,
  onDelete,
  onDeleteEmpty,
  onInsertAfter,
  renderEditor,
  rowRef,
}: CanvasBlockRowProps) {
  const blockTitle = getOutlineTitle(block)
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: block.id })

  return (
    <article
      ref={(element) => {
        setNodeRef(element)
        rowRef?.(element)
      }}
      data-canvas-block-id={block.id}
      data-active={active || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group/canvas-block relative rounded-xl py-3 pl-2 pr-12 transition-colors md:px-4",
        active ? "bg-muted/35 ring-1 ring-border/50" : "hover:bg-muted/25",
        block.disabled && "opacity-55",
        isDragging && "z-20 bg-background shadow-lg ring-1 ring-border opacity-90",
      )}
    >
      <div className="absolute right-1 top-2 flex items-center gap-0.5 transition-opacity md:-left-8 md:right-auto md:top-3 md:opacity-0 md:group-hover/canvas-block:opacity-100 md:group-focus-within/canvas-block:opacity-100">
        <InsertBlockPicker
          ariaLabel={`Insert block after ${blockTitle}`}
          className="size-7 p-0"
          onInsert={(type) => onInsertAfter(block.id, type)}
        >
          <PlusIcon className="size-3.5" />
        </InsertBlockPicker>
        <DropdownMenu open={menuOpen} onOpenChange={(open) => onMenuOpenChange(open ? block.id : null)}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${blockTitle}, block ${index + 1} of ${count}`}
                className={cn(isDragging ? "cursor-grabbing" : "cursor-grab touch-none")}
                {...attributes}
                {...listeners}
              >
                <DotsSixVerticalIcon className="size-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="start" className="w-44">
            <DropdownMenuItem disabled={index === 0} onClick={() => onMove(block.id, -1)}><ArrowUpIcon className="size-4" />Move up</DropdownMenuItem>
            <DropdownMenuItem disabled={index === count - 1} onClick={() => onMove(block.id, 1)}><ArrowDownIcon className="size-4" />Move down</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onDuplicate(block.id)}><CopyIcon className="size-4" />Duplicate</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(block.id)}><TrashIcon className="size-4" />Delete</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {active ? (
        <ActiveBlockActionsProvider
          actions={{
            createNextBlock: () => onInsertAfter(block.id),
            removeCurrentBlock: () => onDeleteEmpty(block.id),
          }}
        >
          <div key={block.id}>{renderEditor(block)}</div>
        </ActiveBlockActionsProvider>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label={`Edit ${blockTitle}, block ${index + 1} of ${count}`}
          className="block w-full cursor-pointer rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("button")) return
            onSelect(block.id)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault()
              onSelect(block.id)
            }
          }}
        >
          <BlockPreview block={block} />
        </div>
      )}

      <div className="mt-2 flex justify-center md:hidden">
        <InsertBlockPicker
          ariaLabel={`Add block below ${blockTitle}`}
          className="gap-1"
          onInsert={(type) => onInsertAfter(block.id, type)}
        >
          <PlusIcon className="size-3" />Add below
        </InsertBlockPicker>
      </div>
    </article>
  )
}

type CanvasPrefs = { wide: boolean; zoom: number }

const CANVAS_PREFS_KEY = "underleaf:canvas-prefs"
const LEGACY_CANVAS_PREFS_KEY = "underleaf:focus-prefs"
const ZOOM_OPTIONS = [1, 1.12, 1.25]

function loadCanvasPrefs(): CanvasPrefs {
  try {
    const raw = localStorage.getItem(CANVAS_PREFS_KEY) ?? localStorage.getItem(LEGACY_CANVAS_PREFS_KEY)
    if (!raw) return { wide: false, zoom: 1 }
    const parsed = JSON.parse(raw) as Partial<CanvasPrefs>
    return {
      wide: parsed.wide === true,
      zoom: typeof parsed.zoom === "number" && ZOOM_OPTIONS.includes(parsed.zoom) ? parsed.zoom : 1,
    }
  } catch {
    return { wide: false, zoom: 1 }
  }
}

function CanvasOptionsPopover({ prefs, onChange }: { prefs: CanvasPrefs; onChange: (patch: Partial<CanvasPrefs>) => void }) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Canvas display options" className="rounded-full border bg-background/85 shadow-sm backdrop-blur dark:bg-neutral-900/85"><SlidersHorizontalIcon className="size-3.5" /></Button>} />
      <PopoverContent align="end" className="w-52 space-y-3 p-3 text-xs">
        <div>
          <p className="mb-1.5 font-medium text-muted-foreground">Column width</p>
          <div className="flex gap-1">
            <Button variant={prefs.wide ? "secondary" : "default"} size="xs" className="flex-1" onClick={() => onChange({ wide: false })}>Comfortable</Button>
            <Button variant={prefs.wide ? "default" : "secondary"} size="xs" className="flex-1" onClick={() => onChange({ wide: true })}>Wide</Button>
          </div>
        </div>
        <div>
          <p className="mb-1.5 font-medium text-muted-foreground">Text size</p>
          <div className="flex gap-1">
            {ZOOM_OPTIONS.map((option) => (
              <Button
                key={option}
                variant={prefs.zoom === option ? "default" : "secondary"}
                size="xs"
                className="flex-1"
                onClick={() => onChange({ zoom: option })}
              >
                {Math.round(option * 100)}%
              </Button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** How long a programmatic smooth scroll is allowed to run before scroll-spy resumes. */
const SCROLL_SETTLE_MS = 180
/** Fraction of the viewport used as the scroll-spy activation line. */
const SPY_THRESHOLD_RATIO = 0.32
const SPY_THRESHOLD_MIN_PX = 120
const SPY_THRESHOLD_MAX_PX = 340

export function DocumentCanvas({
  blocks,
  activeBlockId,
  title,
  onTitleChange,
  onActivate,
  onScrollActivate,
  onMove,
  onDuplicate,
  onDelete,
  onInsertAfter,
  onReorder,
  onDeleteEmpty,
  onAddFirstBlock,
  renderEditor,
}: DocumentCanvasProps) {
  const [menuOpenFor, setMenuOpenFor] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<CanvasPrefs>(loadCanvasPrefs)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )
  const wordCount = useMemo(() => countDocumentWords(blocks), [blocks])
  const activeIndex = activeBlockId ? blocks.findIndex((block) => block.id === activeBlockId) : -1

  const scrollRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef(new Map<string, HTMLElement>())
  const pendingScrollRef = useRef<string | null>(null)
  const suppressSpyRef = useRef(false)
  const settleTimerRef = useRef<number | null>(null)
  const spyFrameRef = useRef<number | null>(null)
  const lastSpyTargetRef = useRef<string | null>(null)
  const prevActiveRef = useRef(activeBlockId)

  const registerRowRef = useCallback((id: string, element: HTMLElement | null) => {
    if (element) rowRefs.current.set(id, element)
    else rowRefs.current.delete(id)
  }, [])

  const suppressSpyUntilSettled = useCallback(() => {
    suppressSpyRef.current = true
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    settleTimerRef.current = window.setTimeout(() => {
      suppressSpyRef.current = false
      settleTimerRef.current = null
    }, SCROLL_SETTLE_MS)
  }, [])

  const releaseSpySuppression = useCallback(() => {
    suppressSpyRef.current = false
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
  }, [])

  // Any change to the active block that was not produced by the scroll-spy is
  // programmatic (click, sidebar, keyboard): smooth-scrolling to it must not
  // let intermediate blocks hijack activation mid-flight.
  useEffect(() => {
    if (prevActiveRef.current === activeBlockId) return
    const cameFromSpy = activeBlockId !== null && activeBlockId === lastSpyTargetRef.current
    prevActiveRef.current = activeBlockId
    lastSpyTargetRef.current = null
    if (cameFromSpy) return
    suppressSpyUntilSettled()
    pendingScrollRef.current = activeBlockId
  }, [activeBlockId, suppressSpyUntilSettled])

  // Runs after DOM commit: scrolls a programmatically-activated block into view.
  useEffect(() => {
    const targetId = pendingScrollRef.current
    if (!targetId) return
    pendingScrollRef.current = null
    const element = rowRefs.current.get(targetId)
    element?.scrollIntoView({ block: "center", behavior: "smooth" })
  })

  useEffect(() => () => {
    if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    if (spyFrameRef.current !== null) cancelAnimationFrame(spyFrameRef.current)
  }, [])

  const computeSpyTarget = useCallback((): string | null => {
    const container = scrollRef.current
    if (!container || blocks.length === 0) return null
    const containerRect = container.getBoundingClientRect()
    const threshold = containerRect.top + Math.min(
      Math.max(container.clientHeight * SPY_THRESHOLD_RATIO, SPY_THRESHOLD_MIN_PX),
      SPY_THRESHOLD_MAX_PX,
    )
    let current: string | null = null
    for (const block of blocks) {
      const element = rowRefs.current.get(block.id)
      if (!element) continue
      if (element.getBoundingClientRect().top <= threshold) current = block.id
    }
    return current ?? blocks[0]?.id ?? null
  }, [blocks])

  const handleScroll = useCallback(() => {
    if (suppressSpyRef.current) {
      suppressSpyUntilSettled()
      return
    }
    if (spyFrameRef.current !== null) return
    spyFrameRef.current = requestAnimationFrame(() => {
      spyFrameRef.current = null
      const target = computeSpyTarget()
      if (!target || target === prevActiveRef.current) return
      lastSpyTargetRef.current = target
      onScrollActivate(target)
    })
  }, [computeSpyTarget, onScrollActivate, suppressSpyUntilSettled])

  const updatePrefs = (patch: Partial<CanvasPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(CANVAS_PREFS_KEY, JSON.stringify(next))
      } catch {
        // Storage unavailable (private mode etc.) — prefs stay session-only.
      }
      return next
    })
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setMenuOpenFor(null)
    const { active, over } = event
    if (!over || active.id === over.id) return
    onReorder(String(active.id), String(over.id))
  }

  return (
    <section aria-label="Document canvas" className="relative flex min-h-0 flex-1 flex-col bg-background">
      {blocks.length > 0 && (
        <div className="pointer-events-none absolute right-4 top-2.5 z-20 flex items-center gap-2">
          <span className="pointer-events-none select-none font-mono text-[10px] text-muted-foreground/80 tabular-nums">
            {wordCount > 0 && <span className="mr-2 hidden sm:inline">{wordCount.toLocaleString()} words ·</span>}
            {activeIndex >= 0 ? `${activeIndex + 1}/${blocks.length}` : `0/${blocks.length}`}
          </span>
          <span className="pointer-events-auto"><CanvasOptionsPopover prefs={prefs} onChange={updatePrefs} /></span>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={releaseSpySuppression}
        onTouchStart={releaseSpySuppression}
        onPointerDown={releaseSpySuppression}
        className="flex-1 overflow-y-auto overscroll-contain scroll-smooth px-4 pb-32 pt-10 md:px-8 md:pt-14 max-md:pb-[calc(8rem+env(safe-area-inset-bottom))]"
      >
        <div className={cn("mx-auto w-full", prefs.wide ? "max-w-5xl" : "max-w-3xl")} style={{ zoom: prefs.zoom }}>
          <input
            value={title}
            onChange={(event) => onTitleChange(event.target.value.slice(0, 100))}
            placeholder="Untitled"
            aria-label="Document title"
            className="mb-10 w-full border-0 bg-transparent px-2 text-4xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/50 md:text-5xl"
          />

          {blocks.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center">
              <p className="text-sm font-medium">Start writing</p>
              <p className="mt-1 text-xs text-muted-foreground">Add a text block, then type / on an empty line to insert anything.</p>
              <Button className="mt-5 gap-1.5" onClick={onAddFirstBlock}><PlusIcon className="size-4" />Add text block</Button>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={blocks.map((block) => block.id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-1">
                  {blocks.map((block, index) => (
                    <CanvasBlockRow
                      key={block.id}
                      rowRef={(element) => registerRowRef(block.id, element)}
                      block={block}
                      index={index}
                      count={blocks.length}
                      active={block.id === activeBlockId}
                      menuOpen={menuOpenFor === block.id}
                      onMenuOpenChange={setMenuOpenFor}
                      onSelect={onActivate}
                      onMove={onMove}
                      onDuplicate={onDuplicate}
                      onDelete={onDelete}
                      onDeleteEmpty={onDeleteEmpty}
                      onInsertAfter={onInsertAfter}
                      renderEditor={renderEditor}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
      </div>
    </section>
  )
}
