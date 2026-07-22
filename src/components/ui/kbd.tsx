import * as React from "react"
import { cn } from "@/lib/utils"

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {}

export function Kbd({ className, children, ...props }: KbdProps) {
  return (
    <kbd
      className={cn(
        "inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded border border-border bg-muted/80 font-mono text-[10px] font-semibold text-foreground shadow-2xs select-none",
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
