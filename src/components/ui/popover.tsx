
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"

import { cn } from "@/lib/utils"

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverPositioner({
  className,
  ...props
}: PopoverPrimitive.Positioner.Props) {
  return (
    <PopoverPrimitive.Positioner
      data-slot="popover-positioner"
      className={cn(
        "z-50 outline-none",
        className
      )}
      {...props}
    />
  )
}

function PopoverContent({
  className,
  align,
  sideOffset = 4,
  anchor,
  side,
  collisionPadding,
  ...props
}: PopoverPrimitive.Popup.Props & Pick<PopoverPrimitive.Positioner.Props, "align" | "sideOffset" | "anchor" | "side" | "collisionPadding">) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPositioner align={align} sideOffset={sideOffset} anchor={anchor} side={side} collisionPadding={collisionPadding}>
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "z-50 w-72 surface-floating p-3 outline-none origin-(--transform-origin) transition duration-150 ease-out motion-reduce:transition-none motion-reduce:animate-none data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-95",
            className
          )}
          {...props}
        />
      </PopoverPositioner>
    </PopoverPrimitive.Portal>
  )
}

export { Popover, PopoverTrigger, PopoverContent }
