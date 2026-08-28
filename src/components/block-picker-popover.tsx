import { useState } from "react"
import { PlusIcon, PushPinIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"
import { icons, labels, blockColors } from "@/components/sortable-block"
import { useMediaQuery } from "@/lib/use-media-query"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import type { BlockType } from "@/types/block"

const categories: { label: string; types: BlockType[] }[] = [
  {
    label: "Text & Structure",
    types: ["heading", "paragraph", "toc", "appendix", "pagebreak", "hr"],
  },
  {
    label: "Content & Academic",
    types: ["code", "image", "table", "math", "barchart", "mermaid", "drawing", "callout", "blockquote", "definition", "list", "footnote"],
  },
  {
    label: "Resume",
    types: ["contact", "experience", "education", "project"],
  },
  {
    label: "Layout & References",
    types: ["shape", "ref", "bibliography"],
  },
]

const shortLabels: Partial<Record<BlockType, string>> = {
  heading: "Heading",
  paragraph: "Text",
  toc: "TOC",
  hr: "Divider",
  math: "Math",
}

interface BlockPickerPopoverProps {
  onAddBlock: (type: BlockType) => void
}

export function BlockPickerContent({ onAdd, onClose, pinnedTypes, onTogglePin }: { onAdd: (type: BlockType) => void; onClose: () => void; pinnedTypes: BlockType[]; onTogglePin: (type: BlockType) => void }) {
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  return (
    <>
      {categories.map((cat, i) => (
        <div key={cat.label}>
          {i > 0 && <Separator className="my-1" />}
          {cat.types.map((type) => {
            const Icon = icons[type]
            const label = shortLabels[type] ?? labels[type]
            const isPinned = pinnedTypes.includes(type)
            return (
              <div
                key={type}
                className="flex items-center w-full rounded-md hover:bg-accent hover:text-accent-foreground group px-1 py-0.5"
              >
                <button
                  type="button"
                  className="flex flex-1 items-center gap-2 h-8 px-1 text-sm font-normal text-left outline-none cursor-pointer"
                  onClick={() => {
                    onAdd(type)
                    onClose()
                  }}
                >
                  <Icon className={cn("size-4 shrink-0", showBlockIconColors ? (blockColors[type] ?? "text-muted-foreground") : "text-muted-foreground")} />
                  <span className="flex-1 truncate">{label}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onTogglePin(type)
                  }}
                  className="p-1 rounded-md opacity-0 group-hover:opacity-100 hover:bg-neutral-300/60 dark:hover:bg-neutral-600/60 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer"
                  aria-label={isPinned ? "Unpin from dock" : "Pin to dock"}
                >
                  <PushPinIcon
                    className={cn("size-3.5", isPinned ? "text-foreground" : "text-muted-foreground")}
                    weight={isPinned ? "fill" : "regular"}
                  />
                </button>
              </div>
            )
          })}
        </div>
      ))}
    </>
  )
}

function BlockPickerPopover({ onAddBlock }: BlockPickerPopoverProps) {
  const pinnedTypes = useEditorUIStore((s) => s.pinnedBlockTypes)
  const onTogglePin = useEditorUIStore((s) => s.togglePinnedType)
  const [open, setOpen] = useState(false)
  const isMobile = useMediaQuery("(max-width: 767px)")

  if (isMobile) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <Button
          variant="default"
          className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9"
          onClick={() => setOpen(true)}
        >
          <PlusIcon weight="regular" className="size-4" />
          Add Block
        </Button>
        <DialogContent className="max-w-72 sm:max-w-sm max-h-[70vh] flex flex-col gap-0 p-0">
          <DialogHeader className="p-4 pb-2">
            <DialogTitle>Add Block</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto px-4 pb-4">
            <BlockPickerContent onAdd={onAddBlock} onClose={() => setOpen(false)} pinnedTypes={pinnedTypes} onTogglePin={onTogglePin} />
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="default" className="w-full rounded-full text-xs font-medium gap-1.5 shrink-0 active:scale-[0.98] h-9">
            <PlusIcon weight="regular" className="size-4" />
            Add Block
          </Button>
        }
      />
      <PopoverContent align="end" className="w-56 p-2 pb-3 max-h-[70vh] overflow-y-auto" sideOffset={8}>
        <BlockPickerContent onAdd={onAddBlock} onClose={() => setOpen(false)} pinnedTypes={pinnedTypes} onTogglePin={onTogglePin} />
      </PopoverContent>
    </Popover>
  )
}

export { BlockPickerPopover }
