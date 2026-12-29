import modelConstants from "./model-constants.json"

/** A callout's style: each has its own color on the page (palette in document-export `callout-colors.ts`). */
export type CalloutVariantId = "info" | "warning" | "tip" | "note" | "success" | "error"
export const CALLOUT_VARIANT_IDS = modelConstants.calloutVariants as readonly CalloutVariantId[]

export function isCalloutVariant(value: unknown): value is CalloutVariantId {
  return typeof value === "string" && (CALLOUT_VARIANT_IDS as readonly string[]).includes(value)
}
