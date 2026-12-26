import type { CalloutVariantId } from "@underleaf/document-core/callout"
/**
 * One palette for the editor, the PDF and DOCX: the accent draws the left edge
 * and the icon, and the fill is the accent at 11% on white, so each style reads
 * as its own color on the page and still prints light.
 */
export const CALLOUT_VARIANTS = {
  info: { fill: "#e7eefd", accent: "#2563eb" },
  warning: { fill: "#fbf0e4", accent: "#d97706" },
  tip: { fill: "#e4f3f7", accent: "#0891b2" },
  note: { fill: "#eef0f2", accent: "#64748b" },
  success: { fill: "#e5f5eb", accent: "#16a34a" },
  error: { fill: "#fbe7e7", accent: "#dc2626" },
} as const satisfies Record<CalloutVariantId, { fill: string; accent: string }>

export type CalloutVariant = keyof typeof CALLOUT_VARIANTS

export const CALLOUT_VARIANT_OPTIONS = [
  { id: "info", label: "Info" },
  { id: "warning", label: "Warning" },
  { id: "tip", label: "Tip" },
  { id: "note", label: "Note" },
  { id: "success", label: "Success" },
  { id: "error", label: "Error" },
] as const satisfies readonly { id: CalloutVariant; label: string }[]

export function normalizeCalloutVariant(value: unknown): CalloutVariant {
  if (value === "danger") return "error"
  if (typeof value === "string" && value in CALLOUT_VARIANTS) {
    return value as CalloutVariant
  }
  return "note"
}

/** The style an icon stands for, used when a callout has no style of its own. */
const ICON_VARIANTS: Readonly<Record<string, CalloutVariant>> = {
  lightbulb: "tip", info: "info", warning: "warning", check: "success", flame: "error",
  question: "info", note: "note", pin: "note", target: "tip", star: "warning", bookmark: "note", lightning: "warning",
}

/** The icon each style starts with when it is picked. */
export const CALLOUT_VARIANT_ICONS: Readonly<Record<CalloutVariant, string>> = {
  info: "info", warning: "warning", tip: "lightbulb", note: "note", success: "check", error: "flame",
}

/**
 * A callout's style: its own `variant`, or else the one its icon stands for
 * (`iconId` is the resolved icon id, see resolveCalloutId), so a warning icon is amber
 * even on callouts written before styles could be picked.
 */
export function calloutVariantOf(element: Readonly<Record<string, unknown>>, iconId?: string): CalloutVariant {
  if (element.variant === "danger" || (typeof element.variant === "string" && element.variant in CALLOUT_VARIANTS)) return normalizeCalloutVariant(element.variant)
  return (iconId && ICON_VARIANTS[iconId]) || "note"
}

/** The icon a callout shows: its own, else its style's usual one (agents' Markdown gives a style and no icon). */
export function calloutIconOf(element: Readonly<Record<string, unknown>>): unknown {
  return element.icon || (element.variant ? CALLOUT_VARIANT_ICONS[calloutVariantOf(element)] : undefined)
}
