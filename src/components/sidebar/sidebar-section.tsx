import { useState } from "react"
import { CaretDownIcon } from "@phosphor-icons/react"
import { getSectionState, setSectionState } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

export interface SidebarSectionProps {
  id: string
  title: string
  defaultOpen?: boolean
  action?: ReactNode
  children: ReactNode
  className?: string
}

export function SidebarSection({
  id,
  title,
  defaultOpen = true,
  action,
  children,
  className,
}: SidebarSectionProps) {
  const [isOpen, setIsOpen] = useState(() => getSectionState(id, defaultOpen))

  const toggleOpen = () => {
    const nextState = !isOpen
    setIsOpen(nextState)
    setSectionState(id, nextState)
  }

  return (
    <div className={cn("mb-2.5", className)}>
      <div className="flex items-center justify-between px-1 py-1 group/header">
        <button
          type="button"
          onClick={toggleOpen}
          className="flex flex-1 items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring rounded px-0.5 py-0.5"
          aria-expanded={isOpen}
        >
          <span>{title}</span>
        </button>

        {action && (
          <div className="order-2 opacity-0 group-hover/header:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
            {action}
          </div>
        )}

        <button
          type="button"
          onClick={toggleOpen}
          className="order-3 flex size-6 items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
          aria-expanded={isOpen}
          aria-label={`${isOpen ? "Collapse" : "Expand"} ${title}`}
        >
          <CaretDownIcon
            className={cn(
              "size-3 text-muted-foreground/70 transition-transform duration-150",
              !isOpen && "-rotate-90"
            )}
            weight="bold"
          />
        </button>
      </div>

      {isOpen && <div className="space-y-0.5 mt-0.5">{children}</div>}
    </div>
  )
}
