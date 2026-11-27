import * as React from "react"
import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { cn } from "@/lib/utils"

interface HoverCardProps extends PreviewCardPrimitive.Root.Props {
  openDelay?: number
  closeDelay?: number
}

const HoverCardContext = React.createContext<{
  openDelay?: number
  closeDelay?: number
}>({})

function HoverCard({ openDelay, closeDelay, ...props }: HoverCardProps) {
  return (
    <HoverCardContext.Provider value={{ openDelay, closeDelay }}>
      <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />
    </HoverCardContext.Provider>
  )
}

interface HoverCardTriggerProps extends Omit<PreviewCardPrimitive.Trigger.Props, "asChild"> {
  asChild?: boolean
}

function HoverCardTrigger({
  asChild,
  delay,
  closeDelay,
  render,
  children,
  ...props
}: HoverCardTriggerProps) {
  const ctx = React.useContext(HoverCardContext)
  const effectiveDelay = delay ?? ctx.openDelay ?? 0
  const effectiveCloseDelay = closeDelay ?? ctx.closeDelay ?? 0

  return (
    <PreviewCardPrimitive.Trigger
      data-slot="hover-card-trigger"
      delay={effectiveDelay}
      closeDelay={effectiveCloseDelay}
      render={asChild && React.isValidElement(children) ? (children as React.ReactElement) : render}
      {...props}
    >
      {!asChild ? children : undefined}
    </PreviewCardPrimitive.Trigger>
  )
}

function HoverCardPositioner({
  className,
  ...props
}: PreviewCardPrimitive.Positioner.Props) {
  return (
    <PreviewCardPrimitive.Positioner
      data-slot="hover-card-positioner"
      className={cn("z-50 outline-none", className)}
      {...props}
    />
  )
}

function HoverCardContent({
  className,
  align = "start",
  alignOffset = 0,
  side = "left",
  sideOffset = 4,
  anchor,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<
    PreviewCardPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor"
  >) {
  return (
    <PreviewCardPrimitive.Portal>
      <HoverCardPositioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "z-50 w-64 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none transition duration-100 ease-in-out motion-reduce:transition-none motion-reduce:animate-none data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
            className
          )}
          {...props}
        />
      </HoverCardPositioner>
    </PreviewCardPrimitive.Portal>
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
