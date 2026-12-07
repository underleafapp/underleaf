import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import type { SliderRootProps } from "@base-ui/react/slider"
import { cn } from "@/lib/utils"

function WidthSlider({
  className,
  value,
  onValueChange,
  min = 25,
  max = 100,
  step = 10,
  suffix = "%",
  showValue = true,
  ...props
}: SliderRootProps<number> & {
  className?: string
  suffix?: string
  /** False when the caller says what the value means itself. */
  showValue?: boolean
}) {
  return (
    <SliderPrimitive.Root
      value={value}
      onValueChange={onValueChange}
      min={min}
      max={max}
      step={step}
      className={cn("", className)}
      {...props}
    >
      {showValue && (
        <div className="flex items-center justify-between mb-1">
          <span className="text-2xs text-muted-foreground">{value}{suffix}</span>
        </div>
      )}
      <SliderPrimitive.Control className="relative flex items-center h-7">
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-muted">
          <SliderPrimitive.Indicator className="absolute h-full rounded-full bg-primary" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb className="absolute top-1/2 -translate-y-1/2 size-4 rounded-full border border-primary/50 bg-background shadow-sm transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50" />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { WidthSlider as Slider }
