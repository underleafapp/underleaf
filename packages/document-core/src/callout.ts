/** A callout's style: each has its own color on the page (palette in document-export `callout-colors.ts`). */
export const CALLOUT_VARIANT_IDS = ["info", "warning", "tip", "note", "success", "error"] as const
export type CalloutVariantId = (typeof CALLOUT_VARIANT_IDS)[number]

export function isCalloutVariant(value: unknown): value is CalloutVariantId {
  return typeof value === "string" && (CALLOUT_VARIANT_IDS as readonly string[]).includes(value)
}
