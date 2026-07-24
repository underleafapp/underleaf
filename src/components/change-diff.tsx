import { PlusIcon, MinusIcon, ArrowsDownUpIcon } from "@phosphor-icons/react"
import type { Block, BlockType } from "@/types/block"

export interface ChangeRecord {
  id: string
  operation: "added" | "removed" | "modified" | "reordered"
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
  if (block.type === "code") return `${(data.language as string) || "code"} ${data.code ? `(${String(data.code).length} chars)` : ""}`
  if (block.type === "image") return (data.caption as string) || (data.file ? "Image" : "Empty image")
  if (block.type === "table") return (data.caption as string) || `Table (${(data.headers as string[])?.length || 0} cols)`
  if (block.type === "math") return (data.equation as string)?.slice(0, 40) || "Math block"
  if (block.type === "barchart") return (data.title as string) || "Chart"
  if (block.type === "callout") return (data.content as string)?.slice(0, 40) || "Callout"
  if (block.type === "blockquote") return (data.quote as string)?.slice(0, 40) || "Blockquote"
  if (block.type === "problem") return `Problem ${data.number as string}`
  return block.type
}

export function ChangeDiff({ change }: { change: ChangeRecord }) {
  const label = change.blockName || blockSummary(change.after || change.before!)

  if (change.operation === "reordered") {
    return (
      <div className="flex items-start gap-2 text-sm py-1.5 px-2 rounded-md bg-blue-500/10 dark:bg-blue-500/20">
        <ArrowsDownUpIcon className="size-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
        <div className="min-w-0">
          <span className="font-medium text-blue-700 dark:text-blue-300">Reordered</span>
          <span className="text-blue-700 dark:text-blue-300"> — </span>
          <span className="text-blue-700 dark:text-blue-300">{label}</span>
        </div>
      </div>
    )
  }

  if (change.operation === "added") {
    return (
      <div className="flex items-start gap-2 text-sm py-1.5 px-2 rounded-md bg-green-500/10 dark:bg-green-500/20">
        <PlusIcon weight="regular" className="size-4 shrink-0 mt-0.5 text-green-600 dark:text-green-400" />
        <div className="min-w-0">
          <span className="font-medium text-green-700 dark:text-green-300">{change.blockType}</span>
          <span className="text-green-700 dark:text-green-300"> — </span>
          <span className="text-green-700 dark:text-green-300">{label}</span>
        </div>
      </div>
    )
  }

  if (change.operation === "removed") {
    return (
      <div className="flex items-start gap-2 text-sm py-1.5 px-2 rounded-md bg-red-500/10 dark:bg-red-500/20">
        <MinusIcon className="size-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
        <div className="min-w-0">
          <span className="font-medium text-red-700 dark:text-red-300">{change.blockType}</span>
          <span className="text-red-700 dark:text-red-300"> — </span>
          <span className="text-red-700 dark:text-red-300">{label}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1 text-sm py-1.5 px-2 rounded-md bg-amber-500/10 dark:bg-amber-500/20">
      <div className="flex items-start gap-2">
        <MinusIcon className="size-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
        <div className="min-w-0">
          <span className="font-medium text-red-700 dark:text-red-300">{change.blockType}</span>
          <span className="text-red-700 dark:text-red-300"> — </span>
          <span className="text-red-700 dark:text-red-300">{blockSummary(change.before!)}</span>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <PlusIcon weight="regular" className="size-4 shrink-0 mt-0.5 text-green-600 dark:text-green-400" />
        <div className="min-w-0">
          <span className="font-medium text-green-700 dark:text-green-300">{change.blockType}</span>
          <span className="text-green-700 dark:text-green-300"> — </span>
          <span className="text-green-700 dark:text-green-300">{blockSummary(change.after!)}</span>
        </div>
      </div>
    </div>
  )
}
