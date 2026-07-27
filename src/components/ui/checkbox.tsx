import { cn } from "@/lib/utils"
import { CheckIcon } from "@phosphor-icons/react"

interface CheckboxProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
  disabled?: boolean
  id?: string
}

function Checkbox({ checked, onCheckedChange, className, disabled, id }: CheckboxProps) {
  return (
    <button type="button"
      role="checkbox"
      aria-checked={checked}
      data-state={checked ? "checked" : "unchecked"}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      id={id}
      className={cn(
        "peer size-4 shrink-0 rounded-sm border border-input bg-background shadow-sm",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary",
        "transition-colors",
        className
      )}
    >
      {checked && <CheckIcon className="size-3 mx-auto" weight="bold" />}
    </button>
  )
}

export { Checkbox }
