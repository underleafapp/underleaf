import * as React from "react"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

function TextareaBorderless({
  className,
  ...props
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      className={cn(
        "border-none bg-muted shadow-none dark:bg-neutral-800/50",
        className
      )}
      {...props}
    />
  )
}

export { TextareaBorderless }
