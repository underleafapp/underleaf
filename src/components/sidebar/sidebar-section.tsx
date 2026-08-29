import { useState } from "react"
import { CaretDownIcon } from "@phosphor-icons/react"
import { getSectionState, setSectionState } from "@/lib/sidebar-storage"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"

export interface SidebarSectionProps {
  id: string
  title: string
  count?: number
  defaultOpen?: boolean
  action?: ReactNode
  children: ReactNode
  className?: string
}

export function SidebarSection({
  id,
  title,
  count,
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
          className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring rounded px-0.5 py-0.5"
          aria-expanded={isOpen}
        >
          <CaretDownIcon
            className={cn(
              "size-3 text-muted-foreground/70 transition-transform duration-150",
              !isOpen && "-rotate-90"
            )}
            weight="bold"
          />
          <span>{title}</span>
          {count !== undefined && count > 0 && (
            <span className="text-[10px] text-muted-foreground/50 tabular-nums ml-1">
              ({count})
            </span>
          )}
        </button>

        {action && (
          <div className="opacity-0 group-hover/header:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
            {action}
          </div>
        )}
      </div>

      {isOpen && <div className="space-y-0.5 mt-0.5">{children}</div>}
    </div>
  )
}
