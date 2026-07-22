import { useState, useRef, useEffect, type ReactNode } from "react"
import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical, Copy, Trash2, Ellipsis, Code, Image, FileText, HelpCircle, Table, Book, List, Bookmark, Minus, ArrowDownToLine, Sigma, BarChart3, Square, CheckSquare, EyeOff, Eye, Terminal, TriangleAlert, Quote, BookOpen } from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Card, CardContent } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import type { Block, BlockType } from "@/types/block"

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
  definition: BookOpen,
}

export type BlockCategory = "structure" | "content" | "academic" | "utility"

export const blockCategory: Record<BlockType, BlockCategory> = {
  cover: "structure",
  section: "structure",
  toc: "structure",
  appendix: "structure",
  code: "content",
  image: "content",
  table: "content",
  math: "content",
  barchart: "content",
  problem: "academic",
  callout: "academic",
  blockquote: "academic",
  definition: "academic",
  hr: "utility",
  pagebreak: "utility",
}

export const categoryLabels: Record<BlockCategory, string> = {
  structure: "Structure",
  content: "Content",
  academic: "Academic",
  utility: "Utility",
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
  definition: "Definition",
}

function renderRichPreview(block: Block): ReactNode {
  const d = block.data as any
  switch (block.type) {
    case "image":
      if (d.preview) {
        return (
          <div className="size-5 shrink-0 rounded overflow-hidden bg-muted ring-1 ring-border/50">
            <img src={d.preview} alt="" className="w-full h-full object-cover" />
          </div>
        )
      }
      return null
    case "code": {
      const code = d.code as string | undefined
      if (code) {
        const firstLine = code.split("\n")[0].slice(0, 28)
        if (!firstLine) return null
        return (
          <span className="text-[10px] font-mono leading-none truncate max-w-[64px] text-muted-foreground bg-muted/60 rounded-sm px-1 py-0.5 shrink-0">
            {firstLine}
          </span>
        )
      }
      return null
    }
    case "callout": {
      const variantColor: Record<string, string> = {
        info: "bg-blue-400",
        warning: "bg-amber-400",
        danger: "bg-red-400",
        tip: "bg-emerald-400",
        note: "bg-muted-foreground",
      }
      return <span className={cn("size-2 rounded-full shrink-0", variantColor[d.variant] || "bg-muted-foreground")} />
    }
    case "barchart": {
      const c = block.data as any
      const ds = c.datasets?.[0]?.data as number[] | undefined
      const colors = c.colors || ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7"]
      if (!ds?.length) return null
      const max = Math.max(...ds, 1)
      return (
        <div className="flex items-end gap-[1.5px] shrink-0 h-3.5">
          {ds.slice(0, 5).map((v: number, i: number) => (
            <span
              key={i}
              className="w-[3px] rounded-t-[1px]"
              style={{ height: `${(v / max) * 100}%`, backgroundColor: colors[i % colors.length] }}
            />
          ))}
        </div>
      )
    }
    default:
      return null
  }
}

export function BlockCardContent({ block, nameSlot, showRichPreview }: { block: Block; nameSlot?: ReactNode; showRichPreview?: boolean }) {
  const Icon = icons[block.type] ?? FileText
  const displayName = block.name || labels[block.type]
  const blockLabel = labels[block.type]
  const preview = getPreview(block)
  const richPreview = showRichPreview ? renderRichPreview(block) : null
  return (
    <>
      {richPreview ?? <Icon className="size-4 text-muted-foreground shrink-0" />}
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
  onSelect: () => void
  onRemove: () => void
  onDuplicate?: () => void
  onRename?: (id: string, name: string) => void
  onToggleDisabled?: () => void
  onRunCodeBlock?: (code: string, language: string) => void
  showCheckbox?: boolean
  isChecked?: boolean
  onToggleCheck?: () => void
  validationError?: string
  isModified?: boolean
}

export function SortableBlock({ block, isSelected, onSelect, onRemove, onDuplicate, onRename, onToggleDisabled, onRunCodeBlock, showCheckbox, isChecked, onToggleCheck, validationError, isModified }: SortableBlockProps) {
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

  const displayName = block.name || labels[block.type]
  const isUtility = block.type === "hr" || block.type === "pagebreak"

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform) }}>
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
              isDragging && "invisible",
              block.disabled && "opacity-50",
              isUtility && "py-0"
            )}
            onClick={onSelect}
          >
            <CardContent className={cn("flex items-center gap-2", isUtility && "py-1")}>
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

              {isUtility ? (
                block.type === "hr" ? (
                  <>
                    <Minus className="size-3 text-muted-foreground/40 shrink-0" />
                    <div className="h-px flex-1 bg-muted-foreground/15" />
                  </>
                ) : (
                  <>
                    <ArrowDownToLine className="size-3 text-muted-foreground/40 shrink-0" />
                    <div className="flex-1 h-px bg-muted-foreground/10" />
                    <span className="text-[10px] text-muted-foreground/30 font-medium uppercase tracking-wider">Page Break</span>
                  </>
                )
              ) : (
                <BlockCardContent
                  block={block}
                  showRichPreview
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
              )}

              {(validationError || isModified) && (
                <span
                  className={cn("size-1.5 rounded-full shrink-0", validationError ? "bg-red-400" : "bg-amber-400")}
                  title={validationError || "Modified since last compile"}
                />
              )}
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
    case "code": return `${d.language}`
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
    case "definition": {
      const d = block.data as any
      return d.term ? `${d.term} — ${d.definition?.slice(0, 40) || ""}` : "New definition"
    }
    default: return "Unknown block"
  }
}
