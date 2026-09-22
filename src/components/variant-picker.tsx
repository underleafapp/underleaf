import { cn } from "@/lib/utils"

export interface VariantPickerOption<T extends string = string> {
  value: T
  label: string
  preview: React.ReactNode
}

/** Thumbnail style picker shared by block editors and the export dialog. */
export function VariantPicker<T extends string>({ options, value, onChange }: { options: VariantPickerOption<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="overflow-x-auto flex gap-2 py-1 -mx-1 px-1">
      {options.map((opt) => (
        <button type="button"
          key={opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            "flex flex-col items-stretch shrink-0 w-24 rounded-lg border cursor-pointer transition-all overflow-hidden",
            value === opt.value
              ? "border-primary ring-1 ring-primary bg-primary/5"
              : "border-border hover:border-muted-foreground/30"
          )}
        >
          <div className="h-11 flex items-center justify-center p-2 bg-muted/20 border-b border-border/50">
            {opt.preview}
          </div>
          <div className="px-2 py-1.5 text-xs font-medium text-center leading-tight">
            {opt.label}
          </div>
        </button>
      ))}
    </div>
  )
}
