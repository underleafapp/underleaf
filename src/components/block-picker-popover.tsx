import { useState } from "react"
import { PlusIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { icons, labels } from "@/components/sortable-block"
import { useMediaQuery } from "@/lib/use-media-query"
import type { BlockType } from "@/types/block"

const categories: { label: string; types: BlockType[] }[] = [
  {
    label: "Structure",
    types: ["cover", "toc", "section", "appendix", "pagebreak", "hr"],
  },
  {
    label: "Content",
    types: ["code", "image", "table", "math", "barchart", "problem", "callout", "blockquote", "definition", "list", "footnote"],
  },
  {
    label: "Layout",
    types: ["shape", "ref"],
  },
  {
    label: "Resume",
    types: ["contact", "experience", "education", "project"],
  },
  {
    label: "References",
    types: ["bibliography"],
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

function BlockPickerContent({ onAdd, onClose }: { onAdd: (type: BlockType) => void; onClose: () => void }) {
  return (
    <>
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
                className="w-full justify-start gap-2 h-9 px-2 text-sm font-normal"
                onClick={() => {
                  onAdd(type)
                  onClose()
                }}
              >
                <Icon className="size-4 text-muted-foreground shrink-0" />
                {label}
              </Button>
            )
          })}
        </div>
      ))}
    </>
  )
}

function BlockPickerPopover({ onAddBlock }: BlockPickerPopoverProps) {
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
        <DialogContent className="sm:max-w-sm max-h-[70vh] flex flex-col gap-0 p-0">
          <DialogHeader className="p-4 pb-2">
            <DialogTitle>Add Block</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto px-4 pb-4">
            <BlockPickerContent onAdd={onAddBlock} onClose={() => setOpen(false)} />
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
      <PopoverContent align="end" className="w-56 p-2 pb-3" sideOffset={8}>
        <BlockPickerContent onAdd={onAddBlock} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

export { BlockPickerPopover }
