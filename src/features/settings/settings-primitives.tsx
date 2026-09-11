import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"

export function CardGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-neutral-100/70 dark:bg-neutral-800/40">
      {title && (
        <div className="px-4 pt-3 pb-1">
          <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">{title}</p>
        </div>
      )}
      <div className="px-4 pt-1 pb-3 space-y-3">{children}</div>
    </div>
  )
}

export function SettingRow({
  label,
  description,
  control,
  id,
}: {
  label: string
  description?: string
  control: ReactNode
  id?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5 min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
        {description && <span className="text-[11px] text-muted-foreground/70">{description}</span>}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

export function Switch({
  id,
  checked,
  onChange,
}: {
  id?: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <button type="button" id={id} role="switch" aria-checked={checked} onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
        checked ? "bg-foreground/80 dark:bg-foreground/70" : "bg-neutral-200 dark:bg-neutral-700",
      )}
    >
      <span className={cn(
        "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
        checked ? "translate-x-4" : "translate-x-0",
      )} />
    </button>
  )
}
