import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  PlusIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react"
import {
  DndContext,
  MouseSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BlockShell } from "@/components/block-shell"
import { DotGridSpotlight } from "@/components/dot-grid-spotlight"
import { getOutlineTitle } from "@/lib/document-outline"
import { ActiveBlockActionsProvider } from "@/components/active-block-actions"
import { countDocumentWords } from "@/lib/document-stats"
import { useTheme } from "@/lib/theme-provider"
import { focusEditorBlock } from "@/lib/editor-navigation"
import { cn } from "@/lib/utils"
import { parseMarkdownToBlocks } from "@/lib/block-operations"
import type { Block, BlockType } from "@/types/block"

export interface DocumentCanvasProps {
  blocks: Block[]
  activeBlockId: string | null
  /** Passive activation while scrolling: expands the block without stealing focus. */
  onScrollActivate: (blockId: string) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  onSplitBlock?: (blockId: string, remainingText: string, newBlockText: string, type?: BlockType) => void
  onMergeBlock?: (blockId: string, currentText?: string) => void
  onTransformBlock?: (blockId: string, newType: BlockType, initialData?: Record<string, unknown>) => void
  onNavigateVertical?: (blockId: string, direction: -1 | 1) => void
  /** Click on a block body: activates it (outline highlight + persisted selection). */
  onSelect: (blockId: string) => void
  onReorder: (activeId: string, overId: string) => void
  onDeleteEmpty: (blockId: string) => void
  onAddFirstBlock: () => void
  onOpenTemplates?: () => void
  onPasteMultiBlock?: (blocks: Block[]) => void
  renderEditor: (block: Block) => ReactNode
}

interface CanvasBlockRowProps {
  block: Block
  index: number
  count: number
  active: boolean
  menuOpen: boolean
  onMenuOpenChange: (blockId: string | null) => void
  onMove: (blockId: string, direction: -1 | 1) => void
  onDuplicate: (blockId: string) => void
  onDelete: (blockId: string) => void
  onDeleteEmpty: (blockId: string) => void
  onInsertAfter: (blockId: string, type?: BlockType) => void
  onSplitBlock?: (blockId: string, remainingText: string, newBlockText: string, type?: BlockType) => void
  onMergeBlock?: (blockId: string, currentText?: string) => void
  onTransformBlock?: (blockId: string, newType: BlockType, initialData?: Record<string, unknown>) => void
  onNavigateVertical?: (blockId: string, direction: -1 | 1) => void
  onSelect: (blockId: string) => void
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
  onMove,
  onDuplicate,
  onDelete,
  onDeleteEmpty,
  onInsertAfter,
  onSplitBlock,
  onMergeBlock,
  onTransformBlock,
  onNavigateVertical,
  onSelect,
  renderEditor,
  rowRef,
}: CanvasBlockRowProps) {
  const blockTitle = getOutlineTitle(block)

  return (
    <BlockShell
      id={block.id}
      title={blockTitle}
      index={index}
      count={count}
      active={active}
      disabled={block.disabled}
      menuOpen={menuOpen}
      onMenuOpenChange={onMenuOpenChange}
      onMove={onMove}
      onDuplicate={onDuplicate}
      onDelete={onDelete}
      onInsertAfter={onInsertAfter}
      onTransform={onTransformBlock}
      onSelect={onSelect}
      rowRef={rowRef}
    >
      <ActiveBlockActionsProvider
        actions={{
          createNextBlock: (type) => onInsertAfter(block.id, type),
          splitCurrentBlock: onSplitBlock ? (rem, next, type) => onSplitBlock(block.id, rem, next, type) : undefined,
          transformCurrentBlock: onTransformBlock ? (type, data) => onTransformBlock(block.id, type, data) : undefined,
          removeCurrentBlock: () => onDeleteEmpty(block.id),
          mergeWithPreviousBlock: onMergeBlock ? (txt) => onMergeBlock(block.id, txt) : undefined,
          navigateVertical: onNavigateVertical ? (dir) => onNavigateVertical(block.id, dir) : undefined,
        }}
      >
        <div key={block.id} className="w-full min-w-0">{renderEditor(block)}</div>
      </ActiveBlockActionsProvider>
    </BlockShell>
  )
}

type CanvasPrefs = { wide: boolean; zoom: number }

/**
 * Empty canvas: the app's dot-grid texture drifting behind a quiet,
 * typography-first call to action.
 */
function CanvasEmptyState({
  onAddFirstBlock,
  onOpenTemplates,
}: Pick<DocumentCanvasProps, "onAddFirstBlock" | "onOpenTemplates">) {
  const { resolvedTheme } = useTheme()
  const dark = resolvedTheme === "dark"
  return (
    <div className="relative flex min-h-[62svh] flex-col items-center justify-center py-16 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-[26rem] -translate-y-1/2 overflow-hidden [mask-image:radial-gradient(ellipse_55%_60%_at_50%_50%,black_30%,transparent_75%)]"
      >
        <DotGridSpotlight
          ambient
          spacing={18}
          baseRadius={1.1}
          activeRadius={1.9}
          interactionRadius={130}
          dotColor={dark ? "rgba(255, 255, 255, 0.07)" : "rgba(0, 0, 0, 0.055)"}
          activeDotColor={dark ? "rgba(255, 255, 255, 0.18)" : "rgba(0, 0, 0, 0.13)"}
        />
      </div>
      <div className="relative">
        <h2 className="text-lg font-medium tracking-tight">Start writing</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Add a text block, then press / on an empty line to insert code, math, tables, and diagrams.
        </p>
        <div className="mt-7 flex items-center justify-center gap-1.5">
          <Button onClick={onAddFirstBlock} className="gap-1.5"><PlusIcon className="size-4" />Add text block</Button>
          {onOpenTemplates && (
            <Button variant="ghost" className="text-muted-foreground hover:text-foreground" onClick={onOpenTemplates}>
              Browse templates
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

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
  onScrollActivate,
  onMove,
  onDuplicate,
  onDelete,
  onInsertAfter,
  onSplitBlock,
  onMergeBlock,
  onTransformBlock,
  onNavigateVertical,
  onSelect,
  onReorder,
  onDeleteEmpty,
  onAddFirstBlock,
  onOpenTemplates,
  onPasteMultiBlock,
  renderEditor,
}: DocumentCanvasProps) {
  const [menuOpenFor, setMenuOpenFor] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<CanvasPrefs>(loadCanvasPrefs)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
  )
  const wordCount = useMemo(() => countDocumentWords(blocks), [blocks])
  const activeIndex = activeBlockId ? blocks.findIndex((block) => block.id === activeBlockId) : -1

  const scrollRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef(new Map<string, HTMLElement>())
  const pendingScrollRef = useRef<string | null>(null)
  const suppressSpyRef = useRef(false)
  const settleTimerRef = useRef<number | null>(null)
  const spyFrameRef = useRef<number | null>(null)
  // Spy activations fired but not yet consumed by a commit. During fast/far
  // scrolling several spy targets are fired before React commits them, so the
  // committed value may lag the latest target — classify as spy by *any*
  // pending activation, not just the latest one, or the lagged commit is
  // mistaken for a programmatic activation and scrolls the panel back.
  const spyActivationsRef = useRef(new Map<string, number>())
  // Timestamp of the most recent user-initiated scroll (wheel/touch/pointer).
  // A pending programmatic scroll is discarded while the user is still
  // scrolling, otherwise the smooth scroll fights the user's scroll and the
  // panel appears to reverse direction.
  const lastUserScrollRef = useRef(0)
  const prevActiveRef = useRef(activeBlockId)

  const registerRowRef = useCallback((id: string, element: HTMLElement | null) => {
    if (element) rowRefs.current.set(id, element)
    else rowRefs.current.delete(id)
  }, [])

  // A click already placed the caret where the user wants it, so the
  // activation must not trigger the programmatic centering scroll — classify
  // it like a spy activation so the commit effect skips the scroll.
  const handleBlockSelect = useCallback((blockId: string) => {
    if (blockId !== prevActiveRef.current) {
      const activations = spyActivationsRef.current
      activations.set(blockId, (activations.get(blockId) ?? 0) + 1)
    }
    onSelect(blockId)
  }, [onSelect])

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
    const spyActivations = spyActivationsRef.current
    const pending = activeBlockId ? spyActivations.get(activeBlockId) ?? 0 : 0
    const cameFromSpy = pending > 0
    prevActiveRef.current = activeBlockId
    // Consume one pending activation for this id; stale entries (fired but
    // never committed, superseded by a later target in the same sweep) are
    // naturally ignored on later activations of the same id and cleaned up
    // when the matching commit finally lands.
    if (pending > 1) spyActivations.set(activeBlockId!, pending - 1)
    else spyActivations.delete(activeBlockId!)
    if (cameFromSpy) return
    suppressSpyUntilSettled()
    pendingScrollRef.current = activeBlockId
  }, [activeBlockId, suppressSpyUntilSettled])

  // Runs after DOM commit: scrolls a programmatically-activated block into view.
  useEffect(() => {
    const targetId = pendingScrollRef.current
    if (!targetId) return
    pendingScrollRef.current = null
    // The user is mid-scroll (fast flick, momentum): never yank the panel
    // back to a block — the current position is where the user is heading.
    const timeSinceUserScroll = Date.now() - lastUserScrollRef.current
    if (timeSinceUserScroll < SCROLL_SETTLE_MS) return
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
    lastUserScrollRef.current = Date.now()
    if (spyFrameRef.current !== null) return
    spyFrameRef.current = requestAnimationFrame(() => {
      spyFrameRef.current = null
      const target = computeSpyTarget()
      if (!target || target === prevActiveRef.current) return
      const activations = spyActivationsRef.current
      activations.set(target, (activations.get(target) ?? 0) + 1)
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
        onPaste={(event) => {
          const target = event.target as HTMLElement | null
          if (target && target.closest("textarea, input, [contenteditable='true'], [data-editor-primary]")) {
            return
          }
          const text = event.clipboardData?.getData("text/plain")
          if (!text) return
          const isMultiBlock = text.includes("\n\n") || /^#+\s/m.test(text) || /^```/m.test(text) || /^[-*+]\s/m.test(text) || /^\d+\.\s/m.test(text)
          if (isMultiBlock && onPasteMultiBlock) {
            const parsed = parseMarkdownToBlocks(text)
            if (parsed.length > 1) {
              event.preventDefault()
              onPasteMultiBlock(parsed)
            }
          }
        }}
        onClick={(e) => {
          const target = e.target as HTMLElement
          if (
            target.closest("[data-canvas-block-id]") ||
            target.closest("button") ||
            target.closest("[role='dialog']") ||
            target.closest("[data-slash-menu]") ||
            target.closest("input") ||
            target.closest("textarea")
          ) {
            return
          }

          if (blocks.length === 0) {
            onAddFirstBlock()
            return
          }

          // Check if click is on/next to a specific row in the side margin
          if (rowRefs.current && e.clientY > 0) {
            let matchedBlockId: string | null = null
            for (const block of blocks) {
              const el = rowRefs.current.get(block.id)
              if (el) {
                const rect = el.getBoundingClientRect()
                if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
                  matchedBlockId = block.id
                  break
                }
              }
            }
            if (matchedBlockId) {
              handleBlockSelect(matchedBlockId)
              focusEditorBlock(matchedBlockId)
              return
            }
          }

          const lastBlock = blocks[blocks.length - 1]
          if (lastBlock.type === "paragraph") {
            const pData = lastBlock.data as { content?: string }
            if (!pData?.content || !pData.content.trim()) {
              focusEditorBlock(lastBlock.id)
              return
            }
          }
          onInsertAfter(lastBlock.id, "paragraph")
        }}
        className="flex-1 overflow-y-auto overscroll-contain scroll-smooth px-4 pb-32 pt-8 md:px-12 md:pt-10 max-md:pb-[calc(8rem+env(safe-area-inset-bottom))]"
      >
        <div className={cn("mx-auto w-full min-h-full flex flex-col", prefs.wide ? "max-w-5xl" : "max-w-3xl")} style={{ zoom: prefs.zoom }}>
          {blocks.length === 0 ? (
            <CanvasEmptyState onAddFirstBlock={onAddFirstBlock} onOpenTemplates={onOpenTemplates} />
          ) : (
            <>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={blocks.map((block) => block.id)} strategy={verticalListSortingStrategy}>
                  <div className="space-y-0.5 w-full">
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
                        onMove={onMove}
                        onDuplicate={onDuplicate}
                        onDelete={onDelete}
                        onDeleteEmpty={onDeleteEmpty}
                        onInsertAfter={onInsertAfter}
                        onSplitBlock={onSplitBlock}
                        onMergeBlock={onMergeBlock}
                        onTransformBlock={onTransformBlock}
                        onNavigateVertical={onNavigateVertical}
                        onSelect={handleBlockSelect}
                        renderEditor={renderEditor}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
              <div
                className="flex-1 min-h-[200px] cursor-text w-full"
                aria-hidden="true"
                data-canvas-bottom-dropzone="true"
                onClick={() => {
                  if (blocks.length === 0) {
                    onAddFirstBlock()
                    return
                  }
                  const lastBlock = blocks[blocks.length - 1]
                  if (lastBlock.type === "paragraph") {
                    const pData = lastBlock.data as { content?: string }
                    if (!pData?.content || !pData.content.trim()) {
                      focusEditorBlock(lastBlock.id)
                      return
                    }
                  }
                  onInsertAfter(lastBlock.id, "paragraph")
                }}
              />
            </>
          )}
        </div>
      </div>
    </section>
  )
}
