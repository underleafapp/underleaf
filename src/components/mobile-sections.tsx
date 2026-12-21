import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ListBulletsIcon } from "@underleaf/document-export/product-icons"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export interface MobileSection {
  key: string
  title: string
  active: boolean
  /** A subsection, set in a little from its section. */
  indent?: boolean
}

/**
 * The sections of a long page (help, legal, a blog post) on a phone: a "Sections" button in the corner
 * that opens the list over the page. Picking one closes it.
 */
export function MobileSections({ label, sections, onPick, className }: { label: string; sections: MobileSection[]; onPick: (key: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={cn("md:hidden fixed right-4 z-20", className ?? "bottom-4")}>
        <Button
          variant="outline"
          size="sm"
          className="rounded-full shadow-lg bg-background/80 backdrop-blur-md h-10 px-4 gap-2"
          onClick={() => setOpen((value) => !value)}
        >
          <ListBulletsIcon className="size-3.5" />
          Sections
        </Button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-30 md:hidden"
          >
            <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="absolute bottom-20 right-4 left-4 rounded-xl border bg-card p-4 shadow-xl"
            >
              <p className="text-xs font-medium text-muted-foreground mb-3">{label}</p>
              <nav className="space-y-1">
                {sections.map((section) => (
                  <button
                    type="button"
                    key={section.key}
                    className={cn(
                      "block w-full text-left text-sm px-3 py-1.5 rounded-lg transition-colors",
                      section.active
                        ? "bg-accent text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                    )}
                    onClick={() => {
                      onPick(section.key)
                      setOpen(false)
                    }}
                  >
                    {section.indent ? <span className="pl-3 text-xs">{section.title}</span> : <span>{section.title}</span>}
                  </button>
                ))}
              </nav>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
