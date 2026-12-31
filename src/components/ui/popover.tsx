import * as React from "react"

import { Popover as PopoverPrimitive } from "@base-ui/react/popover"

import { cn } from "@/lib/utils"

type PopoverContextValue = {
  anchor: Element | null
  setAnchor: (anchor: Element | null) => void
}

const PopoverContext = React.createContext<PopoverContextValue | null>(null)

function Popover({ children, ...props }: PopoverPrimitive.Root.Props) {
  const [anchor, setAnchor] = React.useState<Element | null>(null)

  return (
    <PopoverContext.Provider value={{ anchor, setAnchor }}>
      <PopoverPrimitive.Root data-slot="popover" {...props}>
        {children}
      </PopoverPrimitive.Root>
    </PopoverContext.Provider>
  )
}

type PopoverTriggerProps = PopoverPrimitive.Trigger.Props & {
  asChild?: boolean
}

function PopoverTrigger({
  asChild,
  children,
  ...props
}: PopoverTriggerProps) {
  const render = asChild && React.isValidElement(children) ? children : undefined

  return (
    <PopoverPrimitive.Trigger
      data-slot="popover-trigger"
      render={render}
      nativeButton={render && typeof render.type === 'string' ? render.type === 'button' : undefined}
      {...props}
    >
      {asChild ? undefined : children}
    </PopoverPrimitive.Trigger>
  )
}

type PopoverAnchorProps = React.ComponentProps<"span"> & {
  asChild?: boolean
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") {
    ref(value)
  } else if (ref) {
    ref.current = value
  }
}

function PopoverAnchor({
  asChild,
  children,
  ...props
}: PopoverAnchorProps) {
  const context = React.useContext(PopoverContext)

  if (!context) {
    throw new Error("PopoverAnchor must be used inside <Popover>")
  }

  const setAnchor = React.useCallback(
    (element: HTMLElement | null) => context.setAnchor(element),
    [context]
  )

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ ref?: React.Ref<HTMLElement> }>
    const childRef = child.props.ref

    return React.cloneElement(child, {
      ...props,
      ref: (element: HTMLElement | null) => {
        setAnchor(element)
        assignRef(childRef, element)
      },
    })
  }

  return (
    <span ref={setAnchor} {...props}>
      {children}
    </span>
  )
}

type LegacyFocusHandler = (event: { preventDefault: () => void }) => void

type PopoverContentProps = PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor" | "collisionAvoidance" | "collisionBoundary" | "collisionPadding"
  > & {
    asChild?: boolean
    /** Radix-shaped focus hooks retained for editor integrations. */
    onOpenAutoFocus?: LegacyFocusHandler
    onCloseAutoFocus?: LegacyFocusHandler
    onEscapeKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
  }

function PopoverContent({
  className,
  align = "center",
  alignOffset,
  side,
  sideOffset = 4,
  anchor,
  collisionAvoidance,
  collisionBoundary,
  collisionPadding,
  asChild,
  children,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onKeyDown,
  initialFocus,
  finalFocus,
  ...props
}: PopoverContentProps) {
  const context = React.useContext(PopoverContext)
  const positioningAnchor = anchor ?? context?.anchor

  const resolvedInitialFocus = onOpenAutoFocus
    ? () => {
        const event = { preventDefault: () => undefined }
        onOpenAutoFocus(event)
        return false
      }
    : initialFocus
  const resolvedFinalFocus = onCloseAutoFocus
    ? () => {
        const event = { preventDefault: () => undefined }
        onCloseAutoFocus(event)
        return false
      }
    : finalFocus
  const render = asChild && React.isValidElement(children) ? children : undefined

  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        data-slot="popover-positioner"
        // Above editor content that sets its own z-index (table cells do).
        className="z-(--z-index-menu)"
        anchor={positioningAnchor}
        align={align}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        side={side}
        collisionAvoidance={collisionAvoidance}
        collisionBoundary={collisionBoundary}
        collisionPadding={collisionPadding}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "z-(--z-index-menu) w-72 max-w-[calc(100vw-1rem)] surface-floating p-3 duration-150 outline-none motion-reduce:animate-none motion-reduce:transition-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className
          )}
          render={render}
          initialFocus={resolvedInitialFocus}
          finalFocus={resolvedFinalFocus}
          onKeyDown={(event) => {
            if (event.key === "Escape") onEscapeKeyDown?.(event)
            onKeyDown?.(event)
          }}
          {...props}
        >
          {asChild ? undefined : children}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger }
