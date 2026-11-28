export const CALLOUT_VARIANTS = {
  info: { fill: "#eff6ff", accent: "#3b82f6" },
  warning: { fill: "#fffbeb", accent: "#f59e0b" },
  tip: { fill: "#ecfeff", accent: "#06b6d4" },
  note: { fill: "#f8fafc", accent: "#64748b" },
  success: { fill: "#f0fdf4", accent: "#22c55e" },
  error: { fill: "#fef2f2", accent: "#ef4444" },
} as const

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
