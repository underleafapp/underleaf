/** Captions are Plate fragments, but older persisted media may contain text. */
export function mediaCaptionText(caption: unknown): string {
  if (typeof caption === "string") return caption
  if (!Array.isArray(caption)) return ""
  return caption.map(mediaCaptionNodeText).join("")
}

function mediaCaptionNodeText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof node.text === "string") return node.text
  if ("children" in node && Array.isArray(node.children)) {
    return node.children.map(mediaCaptionNodeText).join("")
  }
  return ""
}
