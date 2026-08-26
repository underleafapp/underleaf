import { RocketIcon, SquaresFourIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { icons as blockIcons, blockColors } from "@/components/sortable-block"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { cn } from "@/lib/utils"
import type { BlockType } from "@/types/block"

const QUICK_BLOCKS = ["section", "code", "image", "table", "math", "toc"] as const

function quickBlockLabel(type: (typeof QUICK_BLOCKS)[number]) {
  return type === "toc" ? "TOC" : type.charAt(0).toUpperCase() + type.slice(1)
}

interface BlocksEmptyStateProps {
  onAdd: (type: BlockType) => void
  onOpenTemplates?: () => void
}

/**
 * Empty state for the blocks sidebar. Shared by the desktop and mobile
 * sidebars so both layouts stay identical.
 */
export function BlocksEmptyState({ onAdd, onOpenTemplates }: BlocksEmptyStateProps) {
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 py-10 text-center">
      <div aria-hidden="true" className="flex size-11 items-center justify-center rounded-xl bg-background shadow-xs ring-1 ring-border/60">
        <SquaresFourIcon weight="regular" className="size-5 text-muted-foreground/45" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">No blocks yet</p>
        <p className="mx-auto max-w-52 text-xs leading-relaxed text-muted-foreground">
          Blocks appear here as an outline as you write. Drop image files anywhere in this panel to add them.
        </p>
      </div>
      <div className="w-full max-w-60 space-y-2">
        <p className="text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground/50">Start with</p>
        <div className="grid grid-cols-3 gap-1.5">
          {QUICK_BLOCKS.map((type) => {
            const Icon = blockIcons[type]
            return (
              <Button key={type} variant="secondary" size="xs" className="rounded-full px-1.5" onClick={() => onAdd(type)}>
                <Icon className={cn("shrink-0", showBlockIconColors ? (blockColors[type] ?? "text-muted-foreground") : "text-muted-foreground")} />
                {quickBlockLabel(type)}
              </Button>
            )
          })}
        </div>
        {onOpenTemplates && (
          <Button
            variant="ghost"
            size="xs"
            className="w-full rounded-full text-muted-foreground hover:text-foreground"
            onClick={onOpenTemplates}
          >
            <RocketIcon weight="regular" className="shrink-0" />
            Start from a template
          </Button>
        )}
      </div>
    </div>
  )
}
