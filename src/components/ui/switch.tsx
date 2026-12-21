// Embossed switch adapted from BoardUI components/base/switch, MIT (public/licenses/boardui.txt).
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
        "relative inline-flex h-[18px] w-[30px] shrink-0 cursor-default items-center rounded-full p-[2px] transition-colors duration-150 motion-reduce:transition-none",
        "ui-focus",
        "disabled:cursor-not-allowed disabled:opacity-40",
        checked ? "bg-brand bg-linear-to-b from-white/15 to-transparent" : "bg-fill-pressed ring-1 ring-inset ring-line",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none grid place-items-center size-[14px] rounded-full bg-white shadow-xs transition-transform duration-150 motion-reduce:transition-none ease-[cubic-bezier(0.2,0,0,1)]",
          checked ? "translate-x-3" : "translate-x-0",
        )}
      >
        <span className={cn("size-1.5 rounded-full ring-1 ring-inset ring-black/5", checked ? "bg-brand" : "bg-black/10")} />
      </span>
    </button>
  )
}

export { Switch }
