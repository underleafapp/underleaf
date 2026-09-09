import { NodeApi } from "platejs"

/** Captions are Plate fragments, but older persisted media may contain text. */
export function mediaCaptionText(caption: unknown): string {
  if (typeof caption === "string") return caption
  if (!Array.isArray(caption)) return ""
  return caption.map((node) => {
    if (!node || typeof node !== "object") return ""
    try {
      return NodeApi.string(node as never)
    } catch {
      return ""
    }
  }).join("")
}
