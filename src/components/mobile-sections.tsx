import { useEffect, useRef, useState } from "react"
import { ListBulletsIcon } from "@underleaf/document-export/product-icons"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"

export interface MobileSection {
  key: string
  title: string
  active: boolean
  indent?: boolean
}

export function MobileSections({ label, sections, onPick, className }: { label: string; sections: MobileSection[]; onPick: (key: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const wide = window.matchMedia("(min-width: 48rem)")
    const close = () => { if (wide.matches) setOpen(false) }
    wide.addEventListener("change", close)
    return () => wide.removeEventListener("change", close)
  }, [open])
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className={cn("md:hidden fixed right-4 z-20", className ?? "bottom-4")}>
        <Button ref={trigger} variant="outline" aria-expanded={open} aria-haspopup="dialog"
          className="h-10 gap-2 rounded-full px-4" onClick={() => setOpen(true)}>
          <ListBulletsIcon className="size-4" />Sections
        </Button>
      </div>
      <SheetContent side="bottom" className="max-h-[85dvh] gap-0" finalFocus={trigger}
        initialFocus={() => {
          current.current?.scrollIntoView({ block: "nearest" })
          return current.current ?? true
        }}>
        <SheetHeader><SheetTitle>{label}</SheetTitle></SheetHeader>
        <nav aria-label={label} className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-5">
          {sections.map(section => (
            <button key={section.key} type="button" ref={section.active ? current : undefined}
              aria-current={section.active ? "location" : undefined}
              className={cn("ui-focus block w-full rounded-md px-3 py-2 text-left text-sm -outline-offset-2 hover:bg-fill-hover",
                section.active ? "bg-fill-selected font-medium" : "text-muted-foreground",
                section.indent && "pl-6 text-xs")}
              onClick={() => { setOpen(false); onPick(section.key) }}>
              {section.title}
            </button>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  )
}
