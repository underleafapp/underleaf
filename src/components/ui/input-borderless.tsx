import * as React from "react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

function InputBorderless({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <Input
      className={cn(
        "border-none bg-muted shadow-none dark:bg-neutral-800/50",
        className
      )}
      {...props}
    />
  )
}

export { InputBorderless }
