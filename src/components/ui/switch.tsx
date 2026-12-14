import { cn } from "@/lib/utils"

interface SwitchProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  id?: string
  disabled?: boolean
  className?: string
  "aria-label"?: string
}

/** On/off switch: 18px tall to sit in a 28px row, in the app's accent when on, as the system draws one. */
function Switch({ checked, onCheckedChange, id, disabled, className, "aria-label": label }: SwitchProps) {
  return (
    <button type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-[18px] w-[30px] shrink-0 cursor-default items-center rounded-full p-[2px] transition-colors duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-40",
        checked ? "bg-brand" : "bg-fill-pressed dark:bg-white/15",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-[14px] rounded-full bg-background shadow-[0_1px_2px_rgb(0_0_0/0.18)] transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
          checked ? "translate-x-3" : "translate-x-0 dark:bg-white",
        )}
      />
    </button>
  )
}

export { Switch }
