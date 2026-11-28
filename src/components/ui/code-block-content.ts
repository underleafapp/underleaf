/**
 * Plate stores a code block as code_line elements. Slate's generic string
 * helper intentionally concatenates descendant text, so preserve line breaks
 * for the runner and clipboard while retaining a safe fallback for old nodes.
 */
function textOf(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  const record = node as { text?: unknown; children?: unknown }
  if (typeof record.text === "string") return record.text
  return Array.isArray(record.children) ? record.children.map(textOf).join("") : ""
}

export function codeBlockContent(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  const children = (node as { children?: unknown }).children
  if (!Array.isArray(children)) return textOf(node)
  const areCodeLines = children.length > 0 && children.every((child) =>
    !!child && typeof child === "object" && (child as { type?: unknown }).type === "code_line",
  )
  return areCodeLines ? children.map(textOf).join("\n") : textOf(node)
}

/** Coerce passthrough schema fields before a renderer calls string methods. */
export function codeBlockLanguage(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "auto"
}
