import { cn } from "@/lib/utils"
import { CheckSquareIcon, SquareIcon } from "@underleaf/document-export/product-icons"

interface CheckboxProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
  disabled?: boolean
  id?: string
  ariaLabel?: string
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
}

function Checkbox({ checked, onCheckedChange, className, disabled, id, ariaLabel, onClick }: CheckboxProps) {
  return (
    <button type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-state={checked ? "checked" : "unchecked"}
      disabled={disabled}
      onClick={(e) => {
        onClick?.(e)
        onCheckedChange(!checked)
      }}
      id={id}
      className={cn(
        "shrink-0 text-muted-foreground hover:text-foreground transition-colors",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
    >
      {checked ? <CheckSquareIcon className="size-4" /> : <SquareIcon className="size-4" />}
    </button>
  )
}

export { Checkbox }
