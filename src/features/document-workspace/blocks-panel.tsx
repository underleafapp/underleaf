"use client"

import { memo, useCallback, useMemo, useState, type DragEvent } from "react"
import {
  CaretDownIcon,
  CaretRightIcon,
  CaretUpIcon,
  ChartBarHorizontalIcon,
  CodeSimpleIcon,
  ColumnsIcon,
  DotsThreeIcon,
  DotsSixVerticalIcon,
  FileDashedIcon,
  ImageIcon,
  ListNumbersIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  NetworkIcon,
  PencilSimpleLineIcon,
  QuotesIcon,
  SquaresFourIcon,
  TableIcon,
  TextAlignLeftIcon,
  TextHFiveIcon,
  TextHFourIcon,
  TextHOneIcon,
  TextHSixIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  CalculatorIcon,
  type Icon,
} from "@phosphor-icons/react"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { scrollToBlock } from "@/components/editor-blocks-nav"
import { useDocumentStore } from "@/editor/document/store"
import { resolveCalloutIcon } from "@/lib/callout-icons"
import { cn } from "@/lib/utils"

export interface BlockCardData {
  id: string
  index: number
  type: string
  name: string
  typeLabel: string
  icon: Icon
  description: string
  colorStyle: string
  badgeStyle?: string
  imageUrl?: string
}

function getNodeText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof (node as Record<string, unknown>).text === "string") {
    return (node as Record<string, unknown>).text as string
  }
  if ("children" in node && Array.isArray((node as Record<string, unknown>).children)) {
    return ((node as Record<string, unknown>).children as unknown[]).map(getNodeText).join("")
  }
  return ""
}

function getNodeId(node: unknown, index: number): string {
  if (node && typeof node === "object") {
    const id = (node as Record<string, unknown>).id
    if (typeof id === "string" && id.trim().length > 0) return id
  }
  return `block-${index}`
}

function formatBlockTypeLabel(typeLabel: string): string {
  return typeLabel
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

/**
 * Extracts structured metadata for each top-level block in the document.
 */
export function extractBlockCards(nodes: unknown): BlockCardData[] {
  if (!Array.isArray(nodes)) return []

  const cards: BlockCardData[] = []

  nodes.forEach((node, index) => {
    if (!node || typeof node !== "object") return
    const id = getNodeId(node, index)
    const rawType = typeof (node as Record<string, unknown>).type === "string"
      ? ((node as Record<string, unknown>).type as string)
      : "p"
    const text = getNodeText(node).trim()

    let name = "Block"
    let typeLabel = rawType.toUpperCase()
    let icon: Icon = SquaresFourIcon
    let description = text
    let colorStyle = "bg-neutral-500/15 text-neutral-600 dark:bg-neutral-500/25 dark:text-neutral-400 border border-neutral-500/25"
    let badgeStyle = "bg-neutral-500/10 text-neutral-700 dark:bg-neutral-500/20 dark:text-neutral-300"
    let imageUrl: string | undefined

    switch (rawType) {
      case "h1":
        name = "Heading 1"
        typeLabel = "H1"
        icon = TextHOneIcon
        description = text || "Heading 1"
        colorStyle = "bg-blue-500/15 text-blue-600 dark:bg-blue-500/25 dark:text-blue-400 border border-blue-500/25"
        badgeStyle = "bg-blue-500/10 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300"
        break
      case "h2":
        name = "Heading 2"
        typeLabel = "H2"
        icon = TextHTwoIcon
        description = text || "Heading 2"
        colorStyle = "bg-indigo-500/15 text-indigo-600 dark:bg-indigo-500/25 dark:text-indigo-400 border border-indigo-500/25"
        badgeStyle = "bg-indigo-500/10 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
        break
      case "h3":
        name = "Heading 3"
        typeLabel = "H3"
        icon = TextHThreeIcon
        description = text || "Heading 3"
        colorStyle = "bg-violet-500/15 text-violet-600 dark:bg-violet-500/25 dark:text-violet-400 border border-violet-500/25"
        badgeStyle = "bg-violet-500/10 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300"
        break
      case "h4":
        name = "Heading 4"
        typeLabel = "H4"
        icon = TextHFourIcon
        description = text || "Heading 4"
        colorStyle = "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25"
        badgeStyle = "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
        break
      case "h5":
        name = "Heading 5"
        typeLabel = "H5"
        icon = TextHFiveIcon
        description = text || "Heading 5"
        colorStyle = "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25"
        badgeStyle = "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
        break
      case "h6":
        name = "Heading 6"
        typeLabel = "H6"
        icon = TextHSixIcon
        description = text || "Heading 6"
        colorStyle = "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25"
        badgeStyle = "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
        break
      case "heading":
        name = "Heading"
        typeLabel = "HEADING"
        icon = TextHOneIcon
        description = text || "Heading"
        colorStyle = "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25"
        badgeStyle = "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
        break
      case "code_block":
      case "code": {
        const lang = (node as Record<string, unknown>).lang || (node as Record<string, unknown>).language
        name = typeof lang === "string" && lang ? `Code (${lang})` : "Code Block"
        typeLabel = "CODE"
        icon = CodeSimpleIcon
        description = text || "Empty code block"
        colorStyle = "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-500/25 dark:text-emerald-400 border border-emerald-500/25"
        badgeStyle = "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
        break
      }
      case "table": {
        const cap = (node as Record<string, unknown>).caption
        const rows = Array.isArray((node as Record<string, unknown>).children)
          ? ((node as Record<string, unknown>).children as unknown[]).length
          : 0
        name = typeof cap === "string" && cap ? `Table: ${cap}` : "Table"
        typeLabel = "TABLE"
        icon = TableIcon
        description = `${rows} row${rows === 1 ? "" : "s"} · Data table`
        colorStyle = "bg-cyan-500/15 text-cyan-600 dark:bg-cyan-500/25 dark:text-cyan-400 border border-cyan-500/25"
        badgeStyle = "bg-cyan-500/10 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300"
        break
      }
      case "callout": {
        name = "Callout"
        typeLabel = "CALLOUT"
        const calloutIconKey = (node as Record<string, unknown>).icon
        icon = resolveCalloutIcon(calloutIconKey)
        description = text || "Callout box"
        colorStyle = "bg-amber-500/15 text-amber-600 dark:bg-amber-500/25 dark:text-amber-400 border border-amber-500/25"
        badgeStyle = "bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
        break
      }
      case "math":
      case "equation": {
        const eq = (node as Record<string, unknown>).texExpression || (node as Record<string, unknown>).equation || text
        name = "Equation"
        typeLabel = "MATH"
        icon = CalculatorIcon
        description = typeof eq === "string" && eq ? eq : "Mathematical formula"
        colorStyle = "bg-fuchsia-500/15 text-fuchsia-600 dark:bg-fuchsia-500/25 dark:text-fuchsia-400 border border-fuchsia-500/25"
        badgeStyle = "bg-fuchsia-500/10 text-fuchsia-700 dark:bg-fuchsia-500/20 dark:text-fuchsia-300"
        break
      }
      case "mermaid": {
        const cap = (node as Record<string, unknown>).caption
        name = typeof cap === "string" && cap ? `Diagram: ${cap}` : "Mermaid Diagram"
        typeLabel = "MERMAID"
        icon = NetworkIcon
        const source = (node as Record<string, unknown>).source
        description = typeof source === "string" && source ? source.slice(0, 50) : "Diagram flow"
        colorStyle = "bg-pink-500/15 text-pink-600 dark:bg-pink-500/25 dark:text-pink-400 border border-pink-500/25"
        badgeStyle = "bg-pink-500/10 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300"
        break
      }
      case "chart":
      case "barchart": {
        const t = (node as Record<string, unknown>).title || (node as Record<string, unknown>).caption
        name = typeof t === "string" && t ? `Chart: ${t}` : "Bar Chart"
        typeLabel = "CHART"
        icon = ChartBarHorizontalIcon
        description = typeof t === "string" && t ? t : "Visual chart"
        colorStyle = "bg-orange-500/15 text-orange-600 dark:bg-orange-500/25 dark:text-orange-400 border border-orange-500/25"
        badgeStyle = "bg-orange-500/10 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
        break
      }
      case "drawing": {
        const cap = (node as Record<string, unknown>).caption
        name = typeof cap === "string" && cap ? `Drawing: ${cap}` : "Drawing"
        typeLabel = "DRAWING"
        icon = PencilSimpleLineIcon
        description = typeof cap === "string" && cap ? cap : "Freehand sketch"
        colorStyle = "bg-purple-500/15 text-purple-600 dark:bg-purple-500/25 dark:text-purple-400 border border-purple-500/25"
        badgeStyle = "bg-purple-500/10 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300"
        break
      }
      case "blockquote":
        name = "Quote"
        typeLabel = "QUOTE"
        icon = QuotesIcon
        description = text || "Empty quote"
        colorStyle = "bg-teal-500/15 text-teal-600 dark:bg-teal-500/25 dark:text-teal-400 border border-teal-500/25"
        badgeStyle = "bg-teal-500/10 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300"
        break
      case "img":
      case "image":
      case "media_embed": {
        const cap = (node as Record<string, unknown>).caption || (node as Record<string, unknown>).name || (node as Record<string, unknown>).alt
        name = typeof cap === "string" && cap ? `Image: ${cap}` : "Image"
        typeLabel = "IMAGE"
        icon = ImageIcon
        const url = (node as Record<string, unknown>).url || (node as Record<string, unknown>).src
        if (typeof url === "string" && url) {
          imageUrl = url
        }
        description = typeof url === "string" && url ? url : (typeof cap === "string" && cap ? cap : "Image attachment")
        colorStyle = "bg-sky-500/15 text-sky-600 dark:bg-sky-500/25 dark:text-sky-400 border border-sky-500/25"
        badgeStyle = "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
        break
      }
      case "toc":
        name = "Table of Contents"
        typeLabel = "TOC"
        icon = ListNumbersIcon
        description = "Document outline"
        colorStyle = "bg-slate-500/15 text-slate-600 dark:bg-slate-500/25 dark:text-slate-400 border border-slate-500/25"
        badgeStyle = "bg-slate-500/10 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300"
        break
      case "column_group":
      case "column":
        name = "Columns"
        typeLabel = "COLUMNS"
        icon = ColumnsIcon
        description = "Multi-column layout"
        colorStyle = "bg-rose-500/15 text-rose-600 dark:bg-rose-500/25 dark:text-rose-400 border border-rose-500/25"
        badgeStyle = "bg-rose-500/10 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
        break
      case "hr":
        name = "Divider"
        typeLabel = "DIVIDER"
        icon = MinusIcon
        description = "Horizontal separator"
        colorStyle = "bg-zinc-500/15 text-zinc-600 dark:bg-zinc-500/25 dark:text-zinc-400 border border-zinc-500/25"
        badgeStyle = "bg-zinc-500/10 text-zinc-700 dark:bg-zinc-500/20 dark:text-zinc-300"
        break
      case "page_break":
        name = "Page Break"
        typeLabel = "BREAK"
        icon = FileDashedIcon
        description = "Forces a new page in PDF"
        colorStyle = "bg-red-500/15 text-red-600 dark:bg-red-500/25 dark:text-red-400 border border-red-500/25"
        badgeStyle = "bg-red-500/10 text-red-700 dark:bg-red-500/20 dark:text-red-300"
        break
      case "toggle":
        name = "Toggle"
        typeLabel = "TOGGLE"
        icon = CaretRightIcon
        description = text || "Collapsible section"
        colorStyle = "bg-amber-500/15 text-amber-600 dark:bg-amber-500/25 dark:text-amber-400 border border-amber-500/25"
        badgeStyle = "bg-amber-500/10 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
        break
      case "p":
      case "paragraph":
      default:
        name = "Paragraph"
        typeLabel = "TEXT"
        icon = TextAlignLeftIcon
        description = text || "Empty paragraph"
        colorStyle = "bg-neutral-500/15 text-neutral-600 dark:bg-neutral-500/25 dark:text-neutral-400 border border-neutral-500/25"
        badgeStyle = "bg-neutral-500/10 text-neutral-700 dark:bg-neutral-500/20 dark:text-neutral-300"
        break
    }

    if (description.length > 70) {
      description = `${description.slice(0, 70)}…`
    }

    cards.push({
      id,
      index,
      type: rawType,
      name,
      typeLabel,
      icon,
      description,
      colorStyle,
      badgeStyle,
      imageUrl,
    })
  })

  return cards
}

export function calculateDestinationIndex(
  sourceIndex: number,
  targetIndex: number,
  position: "before" | "after"
): number {
  if (sourceIndex === targetIndex) return sourceIndex
  if (sourceIndex < targetIndex) {
    return position === "before" ? targetIndex - 1 : targetIndex
  } else {
    return position === "before" ? targetIndex : targetIndex + 1
  }
}

export interface BlocksPanelProps {
  editor: PlateEditor
  nodes?: Value
  active?: boolean
  isMutationLocked?: boolean
  className?: string
}

interface BlocksPanelStaticProps extends BlocksPanelProps {
  nodes: Value
  selectedBlockId?: string | null
}

export function BlockCardIcon({ card }: { card: BlockCardData }) {
  const [imageError, setImageError] = useState(false)
  const Icon = card.icon

  if (card.imageUrl && !imageError) {
    return (
      <div className="relative size-7 shrink-0 overflow-hidden rounded-md bg-muted">
        <img
          src={card.imageUrl}
          alt={card.name}
          onError={() => setImageError(true)}
          className="size-full object-cover"
          loading="lazy"
        />
      </div>
    )
  }

  return (
    <div
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md transition-colors",
        card.colorStyle,
        "border-0"
      )}
    >
      <Icon className="size-3.5" weight="regular" />
    </div>
  )
}

export const BlocksPanelStatic = memo(function BlocksPanelStatic({
  editor,
  nodes,
  active: _active = true,
  isMutationLocked = false,
  className,
  selectedBlockId,
}: BlocksPanelStaticProps) {
  const [searchQuery, setSearchQuery] = useState("")
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<{ index: number; position: "before" | "after" } | null>(null)

  const cards = useMemo(() => extractBlockCards(nodes), [nodes])

  const selectionBlockId = useMemo(() => {
    const topLevelIndex = editor.selection?.anchor.path[0]
    if (typeof topLevelIndex !== "number") return null
    const activeNode = editor.children[topLevelIndex]
    const id = (activeNode as { id?: unknown } | undefined)?.id
    return typeof id === "string" ? id : `block-${topLevelIndex}`
  }, [editor])
  const activeBlockId = selectedBlockId ?? selectionBlockId

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return cards
    return cards.filter(
      (card) =>
        card.name.toLowerCase().includes(q) ||
        card.type.toLowerCase().includes(q) ||
        card.typeLabel.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q)
    )
  }, [cards, searchQuery])

  const handleCardClick = useCallback((cardId: string, index: number) => {
    scrollToBlock(cardId)
    try {
      editor.tf.select([index])
      editor.tf.focus()
    } catch {
      // Best-effort selection
    }
  }, [editor])

  const handleMoveBlock = useCallback((fromIndex: number, direction: "up" | "down") => {
    if (isMutationLocked) return
    const targetIndex = direction === "up" ? fromIndex - 1 : fromIndex + 1
    if (targetIndex < 0 || targetIndex >= editor.children.length) return

    editor.tf.moveNodes({ at: [fromIndex], to: [targetIndex] })
    useDocumentStore.getState().touchContent()
  }, [editor, isMutationLocked])

  const handleDragStart = useCallback((event: DragEvent<HTMLDivElement>, index: number, cardId: string) => {
    if (isMutationLocked) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData("text/plain", String(index))
    event.dataTransfer.setData("application/x-underleaf-block-id", cardId)
    event.dataTransfer.effectAllowed = "move"
    setDraggedIndex(index)
  }, [isMutationLocked])

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    if (isMutationLocked) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"

    const rect = event.currentTarget.getBoundingClientRect()
    const midY = rect.top + rect.height / 2
    const position: "before" | "after" = event.clientY < midY ? "before" : "after"

    setDropTarget((current) => {
      if (current?.index === index && current.position === position) return current
      return { index, position }
    })
  }, [isMutationLocked])

  const handleDragLeave = useCallback(() => {
    // Drop target cleared on parent or drag end
  }, [])

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (isMutationLocked || draggedIndex === null || !dropTarget) {
      setDraggedIndex(null)
      setDropTarget(null)
      return
    }

    const destinationIndex = calculateDestinationIndex(draggedIndex, dropTarget.index, dropTarget.position)

    if (draggedIndex !== destinationIndex) {
      editor.tf.moveNodes({ at: [draggedIndex], to: [destinationIndex] })
      useDocumentStore.getState().touchContent()
    }

    setDraggedIndex(null)
    setDropTarget(null)
  }, [draggedIndex, dropTarget, editor, isMutationLocked])

  const handleDragEnd = useCallback(() => {
    setDraggedIndex(null)
    setDropTarget(null)
  }, [])

  return (
    <div
      className={cn("flex h-full w-full flex-col overflow-hidden bg-transparent select-none", className)}
      onDragOver={(e) => {
        if (draggedIndex !== null) e.preventDefault()
      }}
      onDrop={handleDrop}
    >
      {/* Keep the surrounding panel chrome stable; only block rows are restyled. */}
      {cards.length > 3 && (
        <div className="shrink-0 border-b border-border/40 p-2.5 sm:px-3">
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Filter blocks…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-7 pl-8 pr-2 text-xs"
              aria-label="Filter blocks"
            />
          </div>
        </div>
      )}

      {/* Cards List */}
      <div
        role="list"
        aria-label="Document blocks list"
        className="flex-1 min-h-0 space-y-2 overflow-y-auto p-2"
      >
        {filteredCards.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center text-center text-xs text-muted-foreground">
            {cards.length === 0 ? "No blocks in document." : "No matching blocks found."}
          </div>
        ) : (
          filteredCards.map((card) => {
            const isDragging = draggedIndex === card.index
            const isTarget = dropTarget?.index === card.index
            const showDropBefore = isTarget && dropTarget.position === "before" && draggedIndex !== card.index
            const showDropAfter = isTarget && dropTarget.position === "after" && draggedIndex !== card.index
            const isActive = activeBlockId === card.id

            return (
              <div key={card.id} className="relative">
                {/* Drop Indicator Top */}
                {showDropBefore && (
                  <div
                    data-testid="drop-indicator-before"
                    className="absolute -top-1 left-0 right-0 z-10 h-0.5 rounded-full bg-primary shadow-xs"
                  />
                )}

                <div
                  role="listitem"
                  aria-label={`${card.name}: ${card.description}`}
                  draggable={!isMutationLocked}
                  onDragStart={(e) => handleDragStart(e, card.index, card.id)}
                  onDragOver={(e) => handleDragOver(e, card.index)}
                  onDragLeave={handleDragLeave}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleCardClick(card.id, card.index)}
                  className={cn(
                    "group relative flex w-full min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2.5 transition-[background-color,border-color,transform,opacity] duration-150 cursor-pointer",
                    "border-border/65 bg-background shadow-[0_1px_1px_rgb(0_0_0/0.025)] hover:border-border hover:bg-muted/20",
                    isActive && "border-primary bg-primary/5 ring-1 ring-primary/25",
                    isDragging && "scale-[0.985] border-dashed opacity-40",
                    isMutationLocked && "cursor-default opacity-75"
                  )}
                >
                  {/* Drag Grip Handle */}
                  <div
                    title={isMutationLocked ? "Editing locked" : "Drag to reorder"}
                    className={cn(
                      "flex size-3.5 shrink-0 items-center justify-center text-muted-foreground/55 transition-colors",
                      !isMutationLocked && "cursor-grab active:cursor-grabbing group-hover:text-muted-foreground"
                    )}
                  >
                    <DotsSixVerticalIcon className="size-3.5" weight="regular" />
                  </div>

                  {/* Block Icon / Thumbnail Badge */}
                  <BlockCardIcon card={card} />

                  {/* Block Content Info */}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                    <div className="flex items-center gap-1 overflow-hidden">
                      <span className="truncate text-[13px] font-medium leading-tight text-foreground">
                        {card.name}
                      </span>
                    </div>
                    <p className="truncate text-[11px] leading-tight text-muted-foreground/85">
                      {formatBlockTypeLabel(card.typeLabel)} <span className="px-0.5 text-muted-foreground/55">·</span> {card.description}
                    </p>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Actions for ${card.name}`}
                      onClick={(event) => event.stopPropagation()}
                      className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      <DotsThreeIcon className="size-4" weight="bold" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-32">
                      <DropdownMenuItem
                        disabled={card.index === 0 || isMutationLocked}
                        onClick={() => handleMoveBlock(card.index, "up")}
                        className="gap-2 text-xs"
                      >
                        <CaretUpIcon className="size-3.5" />
                        Move up
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={card.index === cards.length - 1 || isMutationLocked}
                        onClick={() => handleMoveBlock(card.index, "down")}
                        className="gap-2 text-xs"
                      >
                        <CaretDownIcon className="size-3.5" />
                        Move down
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Drop Indicator Bottom */}
                {showDropAfter && (
                  <div
                    data-testid="drop-indicator-after"
                    className="absolute -bottom-1 left-0 right-0 z-10 h-0.5 rounded-full bg-primary shadow-xs"
                  />
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
})

function LiveBlocksPanel(props: BlocksPanelProps) {
  const children = useEditorSelector((currentEditor) => currentEditor.children, []) as Value
  const selection = useEditorSelector((currentEditor) => currentEditor.selection, [])
  const selectedBlockId = useMemo(() => {
    const topLevelIndex = selection?.anchor.path[0]
    if (typeof topLevelIndex !== "number") return null
    const node = children[topLevelIndex]
    const id = (node as { id?: unknown } | undefined)?.id
    return typeof id === "string" ? id : `block-${topLevelIndex}`
  }, [children, selection])

  return <BlocksPanelStatic {...props} nodes={children} selectedBlockId={selectedBlockId} />
}

export const BlocksPanel = memo(function BlocksPanel(props: BlocksPanelProps) {
  if (props.nodes) {
    return <BlocksPanelStatic {...props} nodes={props.nodes} />
  }
  return <LiveBlocksPanel {...props} />
})
