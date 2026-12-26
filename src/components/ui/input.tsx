import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "ui-field h-8 w-full min-w-0 px-2.5 py-1 text-ui placeholder:text-muted-foreground pointer-coarse:text-base file:border-0 file:bg-transparent file:text-ui",
        className
      )}
      {...props}
    />
  )
}

export { Input }
