import { useState } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { icons, labels } from "@/components/sortable-block"
import type { BlockType } from "@/types/block"

const categories: { label: string; types: BlockType[] }[] = [
  {
    label: "Structure",
    types: ["cover", "toc", "section", "appendix", "pagebreak", "hr"],
  },
  {
    label: "Content",
    types: ["code", "image", "table", "math", "barchart", "problem", "callout", "blockquote", "definition"],
  },
  {
    label: "Resume",
    types: ["contact", "experience", "education", "project"],
  },
]

const shortLabels: Partial<Record<BlockType, string>> = {
  cover: "Cover",
  toc: "TOC",
  hr: "Divider",
  math: "Math",
}

interface BlockPickerPopoverProps {
  onAddBlock: (type: BlockType) => void
}

function BlockPickerPopover({ onAddBlock }: BlockPickerPopoverProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button className="w-full h-9 rounded-full px-4 text-xs font-medium gap-1.5 transition-all duration-200 bg-primary text-primary-foreground hover:bg-primary/90 border-none shadow-xs shrink-0 cursor-pointer active:scale-[0.98]">
            <Plus className="size-4" />
            Add Block
          </Button>
        }
      />
      <PopoverContent align="end" className="w-56 p-2 pb-3" sideOffset={8}>
        {categories.map((cat, i) => (
          <div key={cat.label}>
            {i > 0 && <Separator className="my-1" />}
            {cat.types.map((type) => {
              const Icon = icons[type]
              const label = shortLabels[type] ?? labels[type]
              return (
                <Button
                  key={type}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start gap-2 h-8 px-2 text-sm font-normal"
                  onClick={() => {
                    onAddBlock(type)
                    setOpen(false)
                  }}
                >
                  <Icon className="size-4 text-muted-foreground shrink-0" />
                  {label}
                </Button>
              )
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export { BlockPickerPopover }
