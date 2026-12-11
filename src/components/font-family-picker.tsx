import type { CSSProperties } from "react"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FONT_CATALOG, FONT_CATEGORIES, FONT_CATEGORY_LABELS, DEFAULT_FONT_FAMILY, fontDisplayLabel, fontIdForStoredValue, cssFontStack } from "@/lib/fonts"

/**
 * Font selector shared by block editors and the export dialog. Items are
 * keyed by catalog id; a stored legacy family name maps back to its id or
 * the item is never highlighted. Empty value = document default.
 */
export function FontFamilyPicker({ value, onChange, className }: { value?: string; onChange: (v: string) => void; className?: string }) {
  const display = fontIdForStoredValue(value) ?? ""
  return (
    <Select value={display} onValueChange={(v) => onChange(v ?? "")}>
      <SelectTrigger className={className ?? "h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none w-44"}>
        <SelectValue placeholder="Document default">
          {(v: string | null) =>
            v
              ? fontDisplayLabel(v) || v
              : `${DEFAULT_FONT_FAMILY} (Default)`
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="">{DEFAULT_FONT_FAMILY} (Default)</SelectItem>
        </SelectGroup>
        {FONT_CATEGORIES.map((category) => (
          <SelectGroup key={category}>
            <SelectLabel>{FONT_CATEGORY_LABELS[category]}</SelectLabel>
            {FONT_CATALOG.filter((f) => f.category === category).map((f) => (
              <SelectItem key={f.id} value={f.id} style={{ fontFamily: f.family }}>
                {f.family}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Inline style mirroring a chosen font in editor UI surfaces. */
export function fontStyle(value?: string): CSSProperties | undefined {
  const family = cssFontStack(value)
  return family ? { fontFamily: family } : undefined
}
