import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const COLORS = [
  { label: "Black", color: "#000000" },
  { label: "White", color: "#ffffff" },
  { label: "Slate", color: "#64748b" },
  { label: "Gray", color: "#6b7280" },
  { label: "Zinc", color: "#71717a" },
  { label: "Neutral", color: "#737373" },
  { label: "Red", color: "#ef4444" },
  { label: "Orange", color: "#f97316" },
  { label: "Amber", color: "#f59e0b" },
  { label: "Yellow", color: "#eab308" },
  { label: "Lime", color: "#84cc16" },
  { label: "Green", color: "#22c55e" },
  { label: "Emerald", color: "#10b981" },
  { label: "Teal", color: "#14b8a6" },
  { label: "Cyan", color: "#06b6d4" },
  { label: "Sky", color: "#0ea5e9" },
  { label: "Blue", color: "#3b82f6" },
  { label: "Indigo", color: "#6366f1" },
  { label: "Violet", color: "#8b5cf6" },
  { label: "Purple", color: "#a855f7" },
  { label: "Fuchsia", color: "#d946ef" },
  { label: "Rose", color: "#f43f5e" },
]

interface ColorPickerProps {
  value: string
  onChange: (color: string) => void
}

function ColorPicker({ value, onChange }: ColorPickerProps) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(
              "h-8 w-8 shrink-0 rounded-lg border border-input bg-transparent p-0.5 transition-colors hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none cursor-pointer"
            )}
          >
            <span
              className="block h-full w-full rounded-sm"
              style={{ backgroundColor: value || "#000000" }}
            />
          </button>
        }
      />
      <PopoverContent className="w-56" align="start">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span
              className="h-6 w-6 shrink-0 rounded border"
              style={{ backgroundColor: value || "#000000" }}
            />
            <Input
              type="text"
              placeholder="#000000"
              value={value || ""}
              onChange={(e) => {
                const val = e.target.value
                if (val && !/^#[0-9a-fA-F]{0,6}$/.test(val)) return
                onChange(val)
              }}
              className="h-7 text-xs font-mono"
            />
          </div>
          <div className="grid grid-cols-8 gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c.color}
                type="button"
                onClick={() => onChange(c.color)}
                className={cn(
                  "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                  value === c.color && "ring-2 ring-primary ring-offset-1"
                )}
                style={{ backgroundColor: c.color }}
                title={c.label}
              />
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export { ColorPicker }
