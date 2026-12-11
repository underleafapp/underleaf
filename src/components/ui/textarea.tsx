import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg bg-secondary/60 px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground hover:bg-secondary/80 focus:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40 aria-invalid:ring-2 aria-invalid:ring-destructive/30 md:text-sm dark:bg-secondary/50 dark:hover:bg-secondary/70 dark:focus:bg-secondary/90",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
