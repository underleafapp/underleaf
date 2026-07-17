import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical, X, Code, Image, FileText, HelpCircle, Table, Book, List, Bookmark, Minus, ArrowDownToLine, Sigma, Folder, Workflow, BarChart3, ChevronRight, ChevronDown, Square, CheckSquare } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { Block, BlockType, GroupBlockData } from "@/types/block"

const icons: Record<BlockType, typeof FileText> = {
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
  mermaid: Workflow,
  chart: BarChart3,
  group: Folder,
}

const labels: Record<BlockType, string> = {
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
  mermaid: "Mermaid Diagram",
  chart: "Chart",
  group: "Group",
}

interface SortableBlockProps {
  block: Block
  isSelected: boolean
  onSelect: () => void
  onRemove: () => void
  depth?: number
  isExpanded?: boolean
  onToggleExpand?: () => void
  showCheckbox?: boolean
  isChecked?: boolean
  onToggleCheck?: () => void
}

export function SortableBlock({ block, isSelected, onSelect, onRemove, depth = 0, isExpanded, onToggleExpand, showCheckbox, isChecked, onToggleCheck }: SortableBlockProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    disabled: depth > 0,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  const Icon = icons[block.type] ?? FileText
  const preview = getPreview(block)
  const isGroup = block.type === "group"

  return (
    <div ref={setNodeRef} style={style}>
      <Card
        size="sm"
        data-dragging={isDragging || undefined}
        className={cn(
          "cursor-pointer transition-shadow",
          isSelected && "ring-2 ring-primary",
          isDragging && "opacity-50 shadow-lg",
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

          <Icon className="size-4 text-muted-foreground shrink-0" />

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium truncate">{labels[block.type]}</span>
            </div>
            <p className="text-xs text-muted-foreground truncate">{preview}</p>
          </div>

          <Button
            variant="ghost"
            size="icon-xs"
            onClick={(e) => { e.stopPropagation(); onRemove() }}
            className="opacity-0 group-hover/card:opacity-100 transition-opacity shrink-0"
          >
            <X />
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

function getPreview(block: Block): string {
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
    case "hr": return "──────────────"
    case "pagebreak": return "── Page Break ──"
    case "math": return d.equation || "New equation"
    case "mermaid": {
      const m = block.data as any
      return m.caption || m.code?.split("\n")[0] || "New diagram"
    }
    case "chart": {
      const c = block.data as any
      return c.title || c.caption || `${c.labels?.length || 0} labels`
    }
    case "group": {
      const g = block.data as GroupBlockData
      return g.title || `${g.blocks?.length || 0} blocks`
    }
    default: return "Unknown block"
  }
}
