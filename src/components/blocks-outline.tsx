import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core"
import { SortableContext, useSortable, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import {
  ArrowDownIcon,
  ArrowFatLineDownIcon,
  ArrowFatLineUpIcon,
  ArrowUpIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckSquareIcon,
  CodeIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  DotsThreeIcon,
  EyeIcon,
  EyeSlashIcon,
  ImageIcon,
  PencilIcon,
  SquareIcon,
  TerminalIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InputBorderless } from "@/components/ui/input-borderless"
import { DropIndicator } from "@/components/drop-indicator"
import { buildDocumentOutline, filterDocumentOutline, flattenDocumentOutline, type DocumentOutlineNode } from "@/lib/document-outline"
import { icons as blockIcons, blockColors, type BlockRowActions } from "@/components/sortable-block"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { canExportBlockSvg } from "@/lib/export-block"
import { cn } from "@/lib/utils"
import { getDefaultBlockName } from "@/types/block"
import type { Block } from "@/types/block"

const INDENT_STEP_PX = 12
const ROW_BASE_PADDING_PX = 8

export interface BlocksOutlineProps {
  blocks: Block[]
  blocksById: ReadonlyMap<string, Block>
  query: string
  activeBlockId: string | null
  selectionMode: boolean
  checkedIds: ReadonlySet<string>
  multiDragIds: ReadonlySet<string>
  draggedId: string | null
  validationErrors: Record<string, string>
  modifiedIds: ReadonlySet<string>
  culpritIds: ReadonlySet<string>
  actions: BlockRowActions
  /** Display index (within the visible flat list) where a dropped file should land. */
  fileDropIndex?: number | null
  onVisibleOrderChange?: (ids: string[]) => void
  onDragStart?: (event: DragStartEvent) => void
  onDragEnd?: (event: DragEndEvent) => void
  onDragCancel?: (event: DragCancelEvent) => void
  dragOverlay?: ReactNode
}

interface OutlineRowProps {
  node: DocumentOutlineNode
  block: Block
  depth: number
  isCollapsed: boolean
  isActive: boolean
  containsActive: boolean
  isChecked: boolean
  isInSelection: boolean
  isMultiSelected: boolean
  isBeingMultiDragged: boolean
  isDragging: boolean
  selectionMode: boolean
  showTypeLabel: boolean
  statusDot: "error" | "modified" | null
  hasCulprit: boolean
  canRename: boolean
  canRunCode: boolean
  canExportPng: boolean
  actions: BlockRowActions
  registerRef: (id: string, element: HTMLDivElement | null) => void
  onToggleCollapse: (id: string) => void
}

function sectionTextClass(level: number): string {
  if (level <= 1) return "text-[13px] font-semibold"
  if (level === 2) return "text-xs font-medium"
  return "text-xs font-normal"
}

const OutlineRow = memo(function OutlineRow({
  node,
  block,
  depth,
  isCollapsed,
  isActive,
  containsActive,
  isChecked,
  isInSelection,
  isMultiSelected,
  isBeingMultiDragged,
  isDragging,
  selectionMode,
  showTypeLabel,
  statusDot,
  hasCulprit,
  canRename,
  canRunCode,
  canExportPng,
  actions,
  registerRef,
  onToggleCollapse,
}: OutlineRowProps) {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(node.title)
  const inputRef = useRef<HTMLInputElement>(null)
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: sortableDragging,
  } = useSortable({ id: node.id })

  useEffect(() => {
    setDraftName(node.title)
  }, [node.title])

  useEffect(() => {
    if (editingName && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editingName])

  const commitRename = () => {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== node.title && actions.rename) actions.rename(node.id, trimmed)
    else setDraftName(node.title)
  }

  const registerRowRef = useCallback((element: HTMLDivElement | null) => {
    registerRef(node.id, element)
  }, [node.id, registerRef])

  const dragging = isDragging || sortableDragging
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const Icon = blockIcons[node.type]
  const typeLabel = getDefaultBlockName(node.type)
  const level = node.level ?? 0
  const isSection = node.type === "section" || node.type === "appendix"

  return (
    <div
      ref={setNodeRef}
      data-block-id={node.id}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("group/outline-row relative", dragging && "invisible", isBeingMultiDragged && "invisible")}
    >
      {depth > 0 && (
        <span aria-hidden="true" className={cn("pointer-events-none absolute bottom-0 top-0 w-px bg-border/45", containsActive && "bg-foreground/25")} style={{ left: ROW_BASE_PADDING_PX }} />
      )}
      {isActive && (
        <span aria-hidden="true" className="pointer-events-none absolute bottom-1 top-1 w-[2.5px] rounded-full bg-primary mac:bg-[color-mix(in_srgb,var(--mac-accent)_85%,transparent)]" style={{ left: 1 }} />
      )}
      <div
        ref={registerRowRef}
        role="treeitem"
        data-in-selection={isInSelection ? "true" : "false"}
        aria-level={depth + 1}
        aria-selected={isActive}
        aria-expanded={node.children.length > 0 ? !isCollapsed : undefined}
        aria-label={`${node.title}${showTypeLabel ? `, ${typeLabel}` : ""}${node.disabled ? ", Hidden" : ""}`}
        tabIndex={isActive ? 0 : -1}
        onClick={(event) => actions.select(node.id, event)}
        onDoubleClick={() => {
          if (canRename && !selectionMode) {
            actions.menuOpen?.(node.id)
            setEditingName(true)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            actions.select(node.id, event as unknown as React.MouseEvent)
          }
        }}
        className={cn(
          "flex min-w-0 w-full cursor-pointer select-none items-center gap-1.5 rounded-lg py-1.5 pr-1 text-left outline-none transition-colors",
          "hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40",
          isActive ? "bg-accent/70 text-accent-foreground" : containsActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          node.disabled && "opacity-55",
          isInSelection && !isActive && "bg-accent/35",
          isMultiSelected && "bg-accent/50",
          hasCulprit && !isActive && "ring-1 ring-red-400/70 dark:ring-red-500/70",
        )}
        style={{ paddingLeft: ROW_BASE_PADDING_PX + depth * INDENT_STEP_PX }}
      >
        {selectionMode && (
          <span
            role="checkbox"
            aria-checked={isChecked}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation()
              actions.toggleCheck?.(node.id)
            }}
            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          >
            {isChecked ? <CheckSquareIcon className="size-4" /> : <SquareIcon className="size-4" />}
          </span>
        )}

        <button
          type="button"
          aria-hidden="true"
          {...attributes}
          {...listeners}
          tabIndex={-1}
          data-no-swipe
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          title={`Drag to reorder ${node.title}`}
          className="flex h-6 w-3.5 shrink-0 cursor-grab touch-manipulation items-center justify-center text-muted-foreground/0 transition-colors group-hover/outline-row:text-muted-foreground group-hover/outline-row:hover:text-foreground max-md:text-muted-foreground/70 active:cursor-grabbing"
        >
          <DotsSixVerticalIcon weight="regular" className="size-3.5" />
        </button>

        {Icon && (
          <Icon
            className={cn(
              "size-3.5 shrink-0",
              showBlockIconColors ? (blockColors[node.type] ?? "text-muted-foreground") : "text-muted-foreground",
            )}
          />
        )}

        {editingName ? (
          <InputBorderless
            ref={inputRef}
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            onBlur={commitRename}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === "Enter") commitRename()
              if (event.key === "Escape") {
                setDraftName(node.title)
                setEditingName(false)
              }
            }}
            onClick={(event) => event.stopPropagation()}
            className="h-5 min-w-0 flex-1 px-1 py-0 text-xs font-medium"
          />
        ) : (
          <span className={cn(
            "min-w-0 flex-1 truncate",
            isSection ? sectionTextClass(level || 1) : "text-xs",
          )}>
            {node.title}
          </span>
        )}

        {showTypeLabel && !editingName && (
          <span className="shrink-0 text-[9px] uppercase tracking-wide text-muted-foreground/70">{typeLabel}</span>
        )}
        {node.disabled && (
          <span className="shrink-0 rounded bg-muted px-1 py-px text-[8px] uppercase tracking-wide text-muted-foreground">Hidden</span>
        )}
        {statusDot && (
          <span
            className={cn("size-1.5 shrink-0 rounded-full", statusDot === "error" ? "bg-red-400" : "bg-amber-400")}
            title={statusDot === "error" ? "Validation error" : "Modified since last compile"}
          />
        )}

        {node.children.length > 0 && (
          <span
            role="button"
            aria-hidden="true"
            data-testid={`outline-toggle-${node.id}`}
            title={`${isCollapsed ? "Expand" : "Collapse"} ${node.title}`}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onToggleCollapse(node.id)
            }}
            className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
          >
            {isCollapsed ? <CaretRightIcon className="size-3.5" /> : <CaretDownIcon className="size-3.5" />}
          </span>
        )}

        <DropdownMenu>
          <DropdownMenuTrigger
            onClick={(event) => {
              event.stopPropagation()
              actions.menuOpen?.(node.id)
            }}
            className="flex shrink-0 items-center justify-center size-5 rounded-md text-muted-foreground/0 transition-all hover:bg-muted hover:text-foreground group-hover/outline-row:text-muted-foreground max-md:text-muted-foreground"
            aria-label={`Actions for ${node.title}`}
          >
            <DotsThreeIcon weight="regular" className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            {!selectionMode && (
              <>
                {canRename && (
                  <DropdownMenuItem onClick={() => { setEditingName(true) }}>
                    <PencilIcon className="size-4" />
                    Rename
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => actions.insertAbove?.(node.id)}>
                  <ArrowUpIcon className="size-4" />
                  Insert Above
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => actions.insertBelow?.(node.id)}>
                  <ArrowDownIcon className="size-4" />
                  Insert Below
                </DropdownMenuItem>
                {block.type === "code" && canRunCode && (
                  <DropdownMenuItem onClick={() => {
                    const d = block.data as { code?: string; language?: string }
                    actions.runCodeBlock?.(node.id, d.code || "", d.language || "python")
                  }}>
                    <TerminalIcon className="size-4" />
                    Run in Terminal
                  </DropdownMenuItem>
                )}
                {canExportPng && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => actions.exportBlock?.(node.id, "png")}>
                      <ImageIcon className="size-4" />
                      Export as PNG
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!canExportBlockSvg(block)} onClick={() => { if (canExportBlockSvg(block)) actions.exportBlock?.(node.id, "svg") }}>
                      <CodeIcon className="size-4" />
                      Export as SVG
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
              </>
            )}
            {actions.duplicate && (
              <DropdownMenuItem onClick={() => actions.duplicate?.(node.id)}>
                <CopyIcon className="size-4" />
                {isInSelection && selectionMode ? "Duplicate Selected" : "Duplicate"}
              </DropdownMenuItem>
            )}
            {actions.toggleDisabled && (
              <DropdownMenuItem onClick={() => actions.toggleDisabled?.(node.id)}>
                {node.disabled ? <><EyeIcon className="size-4" /> Enable</> : <><EyeSlashIcon className="size-4" /> Disable</>}
              </DropdownMenuItem>
            )}
            {(actions.moveToTop || actions.moveToBottom) && <DropdownMenuSeparator />}
            {actions.moveToTop && (
              <DropdownMenuItem onClick={() => actions.moveToTop?.(node.id)}>
                <ArrowFatLineUpIcon className="size-4" />
                Move to Top
              </DropdownMenuItem>
            )}
            {actions.moveToBottom && (
              <DropdownMenuItem onClick={() => actions.moveToBottom?.(node.id)}>
                <ArrowFatLineDownIcon className="size-4" />
                Move to Bottom
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => actions.remove(node.id)}>
              <TrashIcon className="size-4" />
              {selectionMode && isInSelection ? "Delete Selected" : "Delete"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
})

export function BlocksOutline({
  blocks,
  blocksById,
  query,
  activeBlockId,
  selectionMode,
  checkedIds,
  multiDragIds,
  draggedId,
  validationErrors,
  modifiedIds,
  culpritIds,
  actions,
  fileDropIndex,
  onVisibleOrderChange,
  onDragStart,
  onDragEnd,
  onDragCancel,
  dragOverlay,
}: BlocksOutlineProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const rowRefs = useRef(new Map<string, HTMLDivElement>())
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const tree = useMemo(() => buildDocumentOutline(blocks), [blocks])
  const searching = query.trim().length > 0
  const filtered = useMemo(() => filterDocumentOutline(tree, query), [query, tree])
  const flatFull = useMemo(() => flattenDocumentOutline(tree), [tree])
  const visible = useMemo(
    () => flattenDocumentOutline(filtered, searching ? new Set() : collapsed),
    [collapsed, filtered, searching],
  )

  const parentById = useMemo(() => {
    const map = new Map<string, string | null>()
    for (const entry of flatFull) map.set(entry.node.id, entry.parentId)
    return map
  }, [flatFull])

  const activeAncestors = useMemo(() => {
    const ancestors = new Set<string>()
    if (!activeBlockId) return ancestors
    let parentId = parentById.get(activeBlockId) ?? null
    while (parentId) {
      ancestors.add(parentId)
      parentId = parentById.get(parentId) ?? null
    }
    return ancestors
  }, [activeBlockId, parentById])

  // Reveal the active block: expand its ancestors and keep its row scrolled
  // into view inside the sidebar.
  useEffect(() => {
    if (!activeBlockId) return
    setCollapsed((current) => {
      if (!searching) {
        const next = new Set(current)
        let changed = false
        let parentId = parentById.get(activeBlockId) ?? null
        while (parentId) {
          changed = next.delete(parentId) || changed
          parentId = parentById.get(parentId) ?? null
        }
        if (changed) return next
      }
      return current
    })
    const frame = requestAnimationFrame(() => {
      rowRefs.current.get(activeBlockId)?.scrollIntoView({ block: "nearest" })
    })
    return () => cancelAnimationFrame(frame)
  }, [activeBlockId, parentById, searching])

  useEffect(() => {
    onVisibleOrderChange?.(visible.map(({ node }) => node.id))
  }, [onVisibleOrderChange, visible])

  const registerRef = useCallback((id: string, element: HTMLDivElement | null) => {
    if (element) rowRefs.current.set(id, element)
    else rowRefs.current.delete(id)
  }, [])

  const toggleCollapse = useCallback((id: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  if (blocks.length === 0) return null

  if (visible.length === 0) {
    return (
      <p className="px-3 py-8 text-center text-xs text-muted-foreground">No matching blocks.</p>
    )
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
      <SortableContext items={visible.map(({ node }) => node.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-0.5" role="tree" aria-label="Document blocks">
          {visible.map(({ node, depth }, index) => {
            const isActive = node.id === activeBlockId
            const statusDot = validationErrors[node.id] ? "error" as const : modifiedIds.has(node.id) ? "modified" as const : null
            return (
              <div key={node.id}>
                {fileDropIndex !== null && fileDropIndex !== undefined && index === fileDropIndex && (
                  <DropIndicator index={index} total={visible.length} />
                )}
                <OutlineRow
                  node={node}
                  block={blocksById.get(node.id) ?? ({ id: node.id, type: node.type, data: {} } as Block)}
                  depth={depth}
                  isCollapsed={collapsed.has(node.id) && !searching}
                  isActive={isActive}
                  containsActive={!isActive && activeAncestors.has(node.id)}
                  isChecked={checkedIds.has(node.id)}
                  isInSelection={checkedIds.has(node.id)}
                  isMultiSelected={checkedIds.size > 1 && checkedIds.has(node.id)}
                  isBeingMultiDragged={multiDragIds.has(node.id) && node.id !== draggedId}
                  isDragging={draggedId === node.id}
                  selectionMode={selectionMode}
                  showTypeLabel={node.title !== getDefaultBlockName(node.type)}
                  statusDot={statusDot}
                  hasCulprit={culpritIds.has(node.id)}
                  canRename={Boolean(actions.rename)}
                  canRunCode={Boolean(actions.runCodeBlock)}
                  canExportPng={Boolean(actions.exportBlock)}
                  actions={actions}
                  registerRef={registerRef}
                  onToggleCollapse={toggleCollapse}
                />
              </div>
            )
          })}
          {fileDropIndex !== null && fileDropIndex !== undefined && fileDropIndex >= visible.length && (
            <DropIndicator index={fileDropIndex} total={visible.length} />
          )}
        </div>
      </SortableContext>
      <DragOverlay>{dragOverlay}</DragOverlay>
    </DndContext>
  )
}
