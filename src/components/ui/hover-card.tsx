import * as React from "react"
import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { cn } from "@/lib/utils"

const HoverCard = PreviewCardPrimitive.Root

function HoverCardTrigger({ delay, children }: { delay: number; children: React.ReactElement }) {
  return (
    <PreviewCardPrimitive.Trigger
      data-slot="hover-card-trigger"
      delay={delay}
      closeDelay={0}
      render={children}
    />
  )
}

function HoverCardContent({ className, ...props }: PreviewCardPrimitive.Popup.Props) {
  return (
    <PreviewCardPrimitive.Portal>
      <PreviewCardPrimitive.Positioner
        data-slot="hover-card-positioner"
        className="z-50 outline-none"
        align="start"
        side="left"
        sideOffset={4}
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "z-50 w-64 surface-floating p-4 outline-none transition duration-100 ease-in-out motion-reduce:transition-none motion-reduce:animate-none data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
            className
          )}
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  )
}

export { HoverCard, HoverCardTrigger, HoverCardContent }
