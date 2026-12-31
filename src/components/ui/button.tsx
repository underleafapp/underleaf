import { Spinner } from "./spinner"
import { isValidElement } from "react"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button ui-focus inline-flex cursor-default tabular-nums shrink-0 items-center justify-center rounded-md text-ui font-medium whitespace-nowrap transition-[color,background-color,border-color,opacity,box-shadow,transform] duration-100 ease-out motion-reduce:transition-none select-none disabled:pointer-events-none disabled:opacity-40 aria-invalid:ring-2 aria-invalid:ring-destructive/30 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80",
        outline:
          "bg-card text-card-foreground shadow-xs ring-1 ring-line-strong hover:bg-muted active:bg-secondary aria-expanded:bg-secondary",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-fill-pressed active:bg-fill-pressed aria-expanded:bg-fill-pressed",
        ghost:
          "text-foreground hover:bg-fill-hover active:bg-fill-pressed aria-expanded:bg-fill-pressed aria-pressed:bg-fill-selected",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 active:bg-destructive/25 focus-visible:ring-destructive/30 dark:bg-destructive/20 dark:hover:bg-destructive/30",
        /* The main call to action on a screen: the only button in the accent. Rounded like the platform's own push buttons, as every other button. */
        brand:
          "bg-brand-solid text-brand-ink hover:bg-brand-hover active:bg-brand-pressed",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 px-2.5 text-ui has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-xs":
          "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild,
  children,
  loading,
  disabled,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & { asChild?: boolean; loading?: boolean }) {
  const child = asChild && isValidElement(children) ? children : undefined
  return (
    <ButtonPrimitive
      data-slot="button"
      data-size={size}
      data-variant={variant}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      render={child}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {child ? undefined : loading ? <><Spinner size={size === "xs" ? "xs" : "sm"} aria-hidden />{children}</> : children}
    </ButtonPrimitive>
  )
}

export { Button, buttonVariants }
