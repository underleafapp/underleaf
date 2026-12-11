import * as React from "react"
import { cn } from "@/lib/utils"

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {}

export function Kbd({ className, children, ...props }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-xs bg-fill-pressed font-sans text-2xs font-medium text-muted-foreground select-none",
        className
      )}
      {...props}
    >
      {children}
    </kbd>
  )
}

export function KbdGroup({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("inline-flex items-center gap-1", className)} {...props}>
      {children}
    </div>
  )
}
