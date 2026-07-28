import { cn } from "@/lib/utils"

interface DropIndicatorProps {
  index: number
  total: number
}

export function DropIndicator({ index, total }: DropIndicatorProps) {
  return (
    <div
      data-drop-indicator
      className={cn(
        "relative h-1 my-0.5 -mx-3",
        index === 0 && "mt-0",
        index === total && "mb-0",
      )}
    >
      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-0.5 rounded-full bg-primary" />
      <div className="absolute left-0 top-1/2 -translate-y-1/2 size-2 rounded-full bg-primary shadow-[0_0_6px_rgba(59,130,246,0.5)]" />
    </div>
  )
}
