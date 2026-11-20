import type { ReactNode } from "react"
import { Switch as SharedSwitch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"

export function CardGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-fill-pressed">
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
        {description && <span className="text-2xs text-muted-foreground/70">{description}</span>}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

/** The shared switch with the settings pages' `onChange` signature. */
export function Switch({
  id,
  checked,
  onChange,
}: {
  id?: string
  checked: boolean
  onChange: () => void
}) {
  return <SharedSwitch id={id} checked={checked} onCheckedChange={() => onChange()} />
}
