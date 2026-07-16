import { useSortable } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical, X, Code, Image, FileText, HelpCircle, Table, Book } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import type { Block, BlockType } from "@/types/block"

const icons: Record<BlockType, typeof FileText> = {
  cover: Book,
  section: FileText,
  code: Code,
  image: Image,
  problem: HelpCircle,
  table: Table,
}

const labels: Record<BlockType, string> = {
  cover: "Cover Page",
  section: "Section",
  code: "Code Block",
  image: "Image",
  problem: "Problem",
  table: "Table",
}

interface SortableBlockProps {
  block: Block
  isSelected: boolean
  onSelect: () => void
  onRemove: () => void
}

export function SortableBlock({ block, isSelected, onSelect, onRemove }: SortableBlockProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  const Icon = icons[block.type]
  const preview = getPreview(block)

  return (
    <div ref={setNodeRef} style={style}>
      <Card
        size="sm"
        data-dragging={isDragging || undefined}
        className={cn(
          "cursor-pointer transition-shadow",
          isSelected && "ring-2 ring-primary",
          isDragging && "opacity-50 shadow-lg"
        )}
        onClick={onSelect}
      >
        <CardContent className="flex items-center gap-2">
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <GripVertical className="size-4" />
          </button>

          <Icon className="size-4 text-muted-foreground shrink-0" />

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium truncate">{labels[block.type]}</span>
              <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                {block.type}
              </Badge>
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
  }
}
