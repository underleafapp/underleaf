import * as React from "react"

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

import { cn } from "@/lib/utils"

/**
 * Plate's editor components still import this path, but the implementation is
 * shared with the rest of the application through Base UI. The `asChild` and
 * `delayDuration` adapters keep the small Radix-shaped surface used by the
 * editor while avoiding a second tooltip runtime.
 */
function TooltipProvider({
  // After a short rest, as the system shows tooltips; moving between controls then shows them at once.
  delayDuration = 500,
  ...props
}: TooltipPrimitive.Provider.Props & { delayDuration?: number }) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delay={delayDuration}
      {...props}
    />
  )
}

function Tooltip({ ...props }: TooltipPrimitive.Root.Props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

type TooltipTriggerProps = Omit<TooltipPrimitive.Trigger.Props, "render"> & {
  asChild?: boolean
}

function TooltipTrigger({
  asChild,
  children,
  ...props
}: TooltipTriggerProps) {
  const render = asChild && React.isValidElement(children) ? children : undefined

  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      render={render}
      {...props}
    >
      {asChild ? undefined : children}
    </TooltipPrimitive.Trigger>
  )
}

function TooltipPositioner({
  className,
  ...props
}: TooltipPrimitive.Positioner.Props) {
  return (
    <TooltipPrimitive.Positioner
      data-slot="tooltip-positioner"
      className={cn("outline-none", className)}
      {...props}
    />
  )
}

function TooltipContent({
  className,
  side,
  sideOffset = 4,
  ...props
}: TooltipPrimitive.Popup.Props & {
  side?: TooltipPrimitive.Positioner.Props["side"]
  sideOffset?: TooltipPrimitive.Positioner.Props["sideOffset"]
}) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPositioner side={side} sideOffset={sideOffset}>
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 w-fit rounded-md bg-primary px-2 py-1 text-primary-foreground text-2xs font-medium shadow-md motion-reduce:animate-none motion-reduce:transition-none data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
            className
          )}
          {...props}
        />
      </TooltipPositioner>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger }
