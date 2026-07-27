import * as React from "react"
import { SelectTrigger } from "@/components/ui/select"
import { cn } from "@/lib/utils"

function SelectTriggerBorderless({
  className,
  ...props
}: React.ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger
      className={cn(
        "border-none bg-muted shadow-none dark:bg-neutral-800/50",
        className
      )}
      {...props}
    />
  )
}

export { SelectTriggerBorderless }
