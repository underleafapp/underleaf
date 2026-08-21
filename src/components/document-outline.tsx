import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import {
  ArrowLineDownIcon,
  ArrowLineUpIcon,
  CaretDownIcon,
  CaretRightIcon,
  CircleIcon,
  CopyIcon,
  ListIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { buildDocumentOutline, filterDocumentOutline, flattenDocumentOutline } from "@/lib/document-outline"
import { navigateToEditorBlock } from "@/lib/editor-navigation"
import { useDraftStore } from "@/lib/draft-store"
import { cn } from "@/lib/utils"
import { getDefaultBlockName } from "@/types/block"

interface DocumentOutlineProps {
  onDuplicateBlock?: (id: string) => void
  onMoveBlockToTop?: (id: string) => void
  onMoveBlockToBottom?: (id: string) => void
}

export function DocumentOutline({ onDuplicateBlock, onMoveBlockToTop, onMoveBlockToBottom }: DocumentOutlineProps) {
  const blocks = useDraftStore((state) => state.blocks)
  const selectedId = useDraftStore((state) => state.selectedId)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [activeId, setActiveId] = useState<string | null>(selectedId)
  const searchRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())

  const tree = useMemo(() => buildDocumentOutline(blocks), [blocks])
  const filtered = useMemo(() => filterDocumentOutline(tree, query), [query, tree])
  const visible = useMemo(
    () => flattenDocumentOutline(filtered, query.trim() ? new Set() : collapsed),
    [collapsed, filtered, query],
  )
  const sectionCount = blocks.filter((block) => block.type === "section").length
  const fullOutline = useMemo(() => flattenDocumentOutline(tree), [tree])

  useEffect(() => {
    if (!selectedId) return
    const parentById = new Map(fullOutline.map(({ node, parentId }) => [node.id, parentId]))
    setCollapsed((current) => {
      const next = new Set(current)
      let changed = false
      let parentId = parentById.get(selectedId) ?? null
      while (parentId) {
        changed = next.delete(parentId) || changed
        parentId = parentById.get(parentId) ?? null
      }
      return changed ? next : current
    })
    setActiveId(selectedId)
  }, [fullOutline, selectedId])

  useEffect(() => {
    if (visible.some(({ node }) => node.id === activeId)) return
    const fallback = visible.find(({ node }) => node.id === selectedId)?.node.id ?? visible[0]?.node.id ?? null
    setActiveId(fallback)
  }, [activeId, selectedId, visible])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => searchRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  const toggle = (id: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const focusRow = (index: number) => {
    const id = visible[index]?.node.id
    if (!id) return
    setActiveId(id)
    const target = rowRefs.current.get(id)
    target?.focus()
  }

  const handleRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number, id: string, parentId: string | null, hasChildren: boolean) => {
    const collapseEnabled = !query.trim()
    if (event.key === "d" && !event.metaKey && !event.ctrlKey && !event.altKey && onDuplicateBlock) {
      event.preventDefault()
      onDuplicateBlock(id)
      return
    }
    if (event.altKey && event.key === "Home" && onMoveBlockToTop) {
      event.preventDefault()
      onMoveBlockToTop(id)
      return
    }
    if (event.altKey && event.key === "End" && onMoveBlockToBottom) {
      event.preventDefault()
      onMoveBlockToBottom(id)
      return
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      focusRow(Math.max(0, Math.min(visible.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))))
      return
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      focusRow(event.key === "Home" ? 0 : visible.length - 1)
      return
    }
    if (event.key === "ArrowRight" && hasChildren) {
      event.preventDefault()
      if (collapseEnabled && collapsed.has(id)) toggle(id)
      else focusRow(index + 1)
      return
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      if (collapseEnabled && hasChildren && !collapsed.has(id)) toggle(id)
      else if (parentId) {
        const parentIndex = visible.findIndex((entry) => entry.node.id === parentId)
        if (parentIndex >= 0) focusRow(parentIndex)
      }
    }
  }

  const handleToggleClick = (event: MouseEvent<HTMLSpanElement>, id: string) => {
    event.preventDefault()
    event.stopPropagation()
    if (query.trim()) return
    toggle(id)
  }

  const navigate = (id: string) => {
    navigateToEditorBlock(id)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={(next) => {
      setOpen(next)
      if (!next) setQuery("")
    }}>
      <PopoverTrigger
        render={
          <Button variant="secondary" size="icon" aria-label="Document outline">
            <ListIcon className="size-4" />
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={8} aria-label="Document outline" className="w-[min(24rem,calc(100vw-1rem))] overflow-hidden p-0">
        <div className="border-b px-3 py-3">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Document outline</p>
              <p className="text-xs text-muted-foreground">{blocks.length} blocks · {sectionCount} sections</p>
            </div>
            {collapsed.size > 0 && (
              <Button variant="ghost" size="xs" onClick={() => setCollapsed(new Set())}>Expand all</Button>
            )}
          </div>
          <div className="relative">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" && visible.length > 0) {
                  event.preventDefault()
                  focusRow(0)
                }
              }}
              placeholder="Find a block…"
              aria-label="Search document outline"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="max-h-[22rem] overflow-y-auto p-1.5" role="tree" aria-label="Document blocks">
          {visible.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              {blocks.length === 0 ? "Add a block to start your outline." : "No matching blocks."}
            </p>
          ) : visible.map(({ node, depth, parentId }, index) => {
            const hasChildren = node.children.length > 0
            const isCollapsed = collapsed.has(node.id) && !query.trim()
            const typeLabel = getDefaultBlockName(node.type)
            const baseRowLabel = node.title === typeLabel ? node.title : `${node.title}, ${typeLabel}`
            const rowLabel = node.disabled ? `${baseRowLabel}, Hidden` : baseRowLabel
            const hasActions = Boolean(onDuplicateBlock || onMoveBlockToTop || onMoveBlockToBottom)
            return (
              <div key={node.id} className="group relative flex items-center">
                <button
                  ref={(element) => {
                    if (element) rowRefs.current.set(node.id, element)
                    else rowRefs.current.delete(node.id)
                  }}
                  type="button"
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={selectedId === node.id}
                  aria-expanded={hasChildren ? !isCollapsed : undefined}
                  aria-label={rowLabel}
                  tabIndex={activeId === node.id ? 0 : -1}
                  onFocus={() => setActiveId(node.id)}
                  onClick={() => navigate(node.id)}
                  onKeyDown={(event) => handleRowKeyDown(event, index, node.id, parentId, hasChildren)}
                  className={cn(
                    "flex min-w-0 w-full items-center rounded-md py-1.5 pr-2 text-left outline-none transition-colors group-hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                    selectedId === node.id && "bg-accent text-accent-foreground",
                    node.disabled && "opacity-55",
                  )}
                  style={{ paddingLeft: `${Math.min(depth, 6) * 14}px` }}
                >
                  {hasChildren ? (
                    <span
                      aria-hidden="true"
                      data-testid={`outline-toggle-${node.id}`}
                      title={`${isCollapsed ? "Expand" : "Collapse"} ${node.title}`}
                      onClick={(event) => handleToggleClick(event, node.id)}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                    >
                      {isCollapsed ? <CaretRightIcon /> : <CaretDownIcon />}
                    </span>
                  ) : <span className="flex size-6 shrink-0 items-center justify-center"><CircleIcon className="size-1.5 fill-current text-muted-foreground/60" /></span>}
                  <span className="flex min-w-0 flex-1 items-center gap-2 px-2">
                    <span className="min-w-0 flex-1 truncate text-xs font-medium" title={node.title}>{node.title}</span>
                    {node.title !== typeLabel && <span className="shrink-0 text-[10px] text-muted-foreground">{typeLabel}</span>}
                    {node.disabled && <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground">Hidden</span>}
                  </span>
                </button>
                {hasActions && (
                  <div
                    className="absolute right-1.5 flex items-center gap-0.5 rounded-md border bg-background/95 p-0.5 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100"
                    role="group"
                    aria-label={`Actions for ${node.title}`}
                  >
                    {onDuplicateBlock && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        tabIndex={-1}
                        aria-label={`Duplicate ${node.title}`}
                        title="Duplicate (D)"
                        onClick={(event) => {
                          event.stopPropagation()
                          onDuplicateBlock(node.id)
                        }}
                      >
                        <CopyIcon />
                      </Button>
                    )}
                    {onMoveBlockToTop && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        tabIndex={-1}
                        aria-label={`Move ${node.title} to top`}
                        title="Move to top (Alt+Home)"
                        onClick={(event) => {
                          event.stopPropagation()
                          onMoveBlockToTop(node.id)
                        }}
                      >
                        <ArrowLineUpIcon />
                      </Button>
                    )}
                    {onMoveBlockToBottom && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        tabIndex={-1}
                        aria-label={`Move ${node.title} to bottom`}
                        title="Move to bottom (Alt+End)"
                        onClick={(event) => {
                          event.stopPropagation()
                          onMoveBlockToBottom(node.id)
                        }}
                      >
                        <ArrowLineDownIcon />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {(onDuplicateBlock || onMoveBlockToTop || onMoveBlockToBottom) && (
          <div className="border-t px-3 py-2 text-[10px] text-muted-foreground">
            <span>D duplicate</span>
            <span className="mx-1.5">·</span>
            <span>Alt+Home to top</span>
            <span className="mx-1.5">·</span>
            <span>Alt+End to bottom</span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
