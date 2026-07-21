import { Plus, Minus, SquarePen } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { Block, BlockType } from "@/types/block"

export interface ChangeRecord {
  id: string
  operation: "added" | "removed" | "modified"
  blockId: string
  blockType: BlockType
  blockName?: string
  before?: Block
  after?: Block
}

function blockSummary(block: Block): string {
  const data = block.data as Record<string, unknown>
  if (block.type === "cover") return (data.title as string) || "Cover"
  if (block.type === "section") return `"${(data.heading as string) || "Untitled"}"`
  if (block.type === "code") return `${(data.language as string) || "code"}${data.code ? ` (${String(data.code).length} chars)` : ""}`
  if (block.type === "image") return (data.caption as string) || (data.file ? "Image" : "Empty image")
  if (block.type === "table") return (data.caption as string) || `Table (${(data.headers as string[])?.length || 0} cols)`
  if (block.type === "math") return (data.equation as string)?.slice(0, 40) || "Math block"
  if (block.type === "barchart") return (data.title as string) || "Chart"
  if (block.type === "callout") return (data.content as string)?.slice(0, 40) || "Callout"
  if (block.type === "blockquote") return (data.quote as string)?.slice(0, 40) || "Blockquote"
  if (block.type === "problem") return `Problem ${data.number as string}`
  if (block.type === "group") return (data.title as string) || "Group"
  return block.type
}

export function ChangeDiff({ change }: { change: ChangeRecord }) {
  const label = change.blockName || blockSummary(change.after || change.before!)

  const Icon = change.operation === "added" ? Plus :
    change.operation === "removed" ? Minus : SquarePen

  const badgeVariant = change.operation === "added" ? "default" :
    change.operation === "removed" ? "destructive" : "secondary"

  const badgeLabel = change.operation === "added" ? "Added" :
    change.operation === "removed" ? "Removed" : "Modified"

  return (
    <div className="flex items-center gap-2 text-sm py-1.5 px-1 rounded-md hover:bg-muted/50 transition-colors">
      <Badge variant={badgeVariant} className="shrink-0 gap-1 min-w-[70px] justify-center">
        <Icon className="size-3" />
        {badgeLabel}
      </Badge>
      <span className="text-muted-foreground font-medium shrink-0">{change.blockType}</span>
      <span className="truncate text-foreground">{label}</span>
    </div>
  )
}
