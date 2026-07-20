import { useState, useRef, useEffect, type ReactNode } from "react"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical, Copy, Trash2, Ellipsis, Code, Image, FileText, HelpCircle, Table, Book, List, Bookmark, Minus, ArrowDownToLine, Sigma, Folder, BarChart3, ChevronRight, ChevronDown, Square, CheckSquare, EyeOff, Eye, Terminal, TriangleAlert, Quote } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import type { Block, BlockType, GroupBlockData } from "@/types/block"

export const icons: Record<BlockType, typeof FileText> = {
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
  callout: TriangleAlert,
  blockquote: Quote,
  group: Folder,
}

export const labels: Record<BlockType, string> = {
  cover: "Cover Page",
  section: "Section",
  code: "Code Block",
  image: "Image",
  problem: "Problem",
  table: "Table",
  toc: "Table of Contents",
  appendix: "Appendix",
  hr: "Horizontal Rule",
  pagebreak: "Page Break",
  math: "Math Equation",
  barchart: "Bar Chart",
  callout: "Callout",
  blockquote: "Block Quote",
  group: "Group",
}

export function BlockCardContent({ block, nameSlot }: { block: Block; nameSlot?: ReactNode }) {
  const Icon = icons[block.type] ?? FileText
  const displayName = block.name || labels[block.type]
  const blockLabel = labels[block.type]
  const preview = getPreview(block)
  return (
    <>
      <Icon className="size-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        {nameSlot ?? <span className="text-sm font-medium truncate block">{displayName}</span>}
        <p className="text-xs text-muted-foreground truncate">
          {blockLabel}{preview ? ` — ${preview}` : ""}
        </p>
      </div>
    </>
  )
}

interface SortableBlockProps {
  block: Block
  isSelected: boolean
  isDragOver?: boolean
  onSelect: () => void
  onRemove: () => void
  onDuplicate?: () => void
  onRename?: (id: string, name: string) => void
  onToggleDisabled?: () => void
  onRunCodeBlock?: (code: string, language: string) => void
  depth?: number
  isExpanded?: boolean
  onToggleExpand?: () => void
  showCheckbox?: boolean
  isChecked?: boolean
  onToggleCheck?: () => void
}

export function SortableBlock({ block, isSelected, isDragOver, onSelect, onRemove, onDuplicate, onRename, onToggleDisabled, onRunCodeBlock, depth = 0, isExpanded, onToggleExpand, showCheckbox, isChecked, onToggleCheck }: SortableBlockProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({
    id: block.id,
  })

  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(block.name || labels[block.type])
  const inputRef = useRef<HTMLInputElement>(null)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)

  useEffect(() => {
    if (editingName && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editingName])

  useEffect(() => {
    setDraftName(block.name || labels[block.type])
  }, [block.name])

  const commitRename = () => {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== block.name && onRename) {
      onRename(block.id, trimmed)
    } else {
      setDraftName(block.name || labels[block.type])
    }
  }

  const style = {
    transform: isDragOver ? undefined : CSS.Transform.toString(transform),
  }

  const isGroup = block.type === "group"
  const displayName = block.name || labels[block.type]

  return (
    <div ref={setNodeRef} style={style}>
      <DropdownMenu open={contextMenuOpen} onOpenChange={setContextMenuOpen}>
        <div
          onContextMenu={(e) => {
            e.preventDefault()
            setContextMenuOpen(true)
          }}
        >
          <Card
            size="sm"
            data-dragging={isDragging || undefined}
            className={cn(
              "cursor-pointer transition-shadow duration-200 group/card",
              isSelected && "ring-2 ring-primary",
              isDragOver && "ring-2 ring-primary/50 bg-primary/5",
              isDragging && "invisible",
              block.disabled && "opacity-50",
              depth > 0 && "ml-5"
            )}
            onClick={onSelect}
          >
            <CardContent className="flex items-center gap-2">
              {showCheckbox && (
                <button
                  onClick={(e) => { e.stopPropagation(); onToggleCheck?.() }}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  {isChecked ? <CheckSquare className="size-4" /> : <Square className="size-4" />}
                </button>
              )}

              <button
                {...attributes}
                {...listeners}
                className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors shrink-0"
              >
                <GripVertical className="size-4" />
              </button>

              {isGroup && onToggleExpand && (
                <button
                  onClick={(e) => { e.stopPropagation(); onToggleExpand() }}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                </button>
              )}

              <BlockCardContent
                block={block}
                nameSlot={editingName ? (
                  <Input
                    ref={inputRef}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      e.stopPropagation()
                      if (e.key === "Enter") commitRename()
                      if (e.key === "Escape") {
                        setDraftName(block.name || labels[block.type])
                        setEditingName(false)
                      }
                    }}
                    className="h-6 text-sm font-medium px-1 py-0"
                    onClick={(e) => e.stopPropagation()}
                  />
                ) : (
                  <button
                    className="block w-full text-left"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      setEditingName(true)
                    }}
                  >
                    <span className="text-sm font-medium truncate block">{displayName}</span>
                  </button>
                )}
              />

              <DropdownMenuTrigger
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  "shrink-0 transition-opacity inline-flex items-center justify-center size-6 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground",
                  "md:opacity-0 md:group-hover/card:opacity-100"
                )}
              >
                <Ellipsis className="size-4" />
              </DropdownMenuTrigger>
            </CardContent>
          </Card>
        </div>

        <DropdownMenuContent align="end" className="min-w-36">
          {block.type === "code" && onRunCodeBlock && (
            <DropdownMenuItem onClick={() => { const d = block.data as any; onRunCodeBlock(d.code || "", d.language || "python"); setContextMenuOpen(false) }}>
              <Terminal className="size-4" />
              Run in Terminal
            </DropdownMenuItem>
          )}
          {onDuplicate && (
            <DropdownMenuItem onClick={() => { onDuplicate(); setContextMenuOpen(false) }}>
              <Copy className="size-4" />
              Duplicate
            </DropdownMenuItem>
          )}
          {onToggleDisabled && (
            <DropdownMenuItem onClick={() => { onToggleDisabled(); setContextMenuOpen(false) }}>
              {block.disabled
                ? <><Eye className="size-4" /> Enable</>
                : <><EyeOff className="size-4" /> Disable</>}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={() => { onRemove(); setContextMenuOpen(false) }}
          >
            <Trash2 className="size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function getPreview(block: Block): string {
  const d = block.data as any
  switch (block.type) {
    case "cover": return d.title || "Untitled"
    case "section": return d.heading || "No heading"
    case "code": return `${d.language} — ${d.caption || "no caption"}`
    case "image": return d.caption || "Upload an image"
    case "problem": return `Q${d.number}`
    case "table": return d.headers?.filter(Boolean).join(", ") || "New table"
    case "toc": return d.title || "Table of Contents"
    case "appendix": return d.title || "Untitled"
    case "hr": return ""
    case "pagebreak": return "── Page Break ──"
    case "math": return d.equation || "New equation"
    case "barchart": {
      const c = block.data as any
      return c.title || c.caption || `${c.labels?.length || 0} labels`
    }
    case "callout": {
      const c = block.data as any
      return c.variant ? `${c.variant} — ${c.content?.slice(0, 40) || ""}` : c.content?.slice(0, 40) || "Empty callout"
    }
    case "blockquote": {
      const d = block.data as any
      return (d.quote?.slice(0, 50) || "Empty quote") + (d.citation ? ` — ${d.citation}` : "")
    }
    case "group": {
      const g = block.data as GroupBlockData
      return g.title || `${g.blocks?.length || 0} blocks`
    }
    default: return "Unknown block"
  }
}
