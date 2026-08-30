export type DraftPreviewKind = "heading" | "body" | "code" | "table" | "media" | "divider" | "meta"

export interface DraftPreviewBlock {
  kind: DraftPreviewKind
  label: string
  text?: string
}

const MAX_PREVIEW_BLOCKS = 5
const MAX_PREVIEW_TEXT = 240

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function truncate(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim()
  return normalized.length > MAX_PREVIEW_TEXT
    ? `${normalized.slice(0, MAX_PREVIEW_TEXT - 1)}…`
    : normalized
}

function extractText(value: unknown, separator = ""): string {
  const record = asRecord(value)
  if (!record) return ""
  if (typeof record.text === "string") return record.text
  if (!Array.isArray(record.children)) return ""
  return record.children.map((child) => extractText(child, separator)).filter(Boolean).join(separator)
}

function preview(kind: DraftPreviewKind, label: string, text = ""): DraftPreviewBlock {
  const truncated = truncate(text)
  return truncated ? { kind, label, text: truncated } : { kind, label }
}

function previewFromPlateNode(node: unknown): DraftPreviewBlock | null {
  const record = asRecord(node)
  if (!record) return null
  const type = asString(record.type) || "p"

  if (/^h[1-6]$/.test(type)) return preview("heading", "Heading", extractText(record))
  if (type === "p") return preview("body", "Paragraph", extractText(record))
  if (type === "blockquote") return preview("body", "Quote", extractText(record))
  if (type === "callout") return preview("body", "Callout", extractText(record))
  if (type === "code_block") return preview("code", asString(record.lang) || "Code", extractText(record, "\n"))
  if (type === "equation") {
    return preview("meta", "Equation", asString(record.texExpression) || extractText(record))
  }
  if (type === "table") {
    return preview("table", "Table", extractText(record, " · "))
  }
  if (type === "hr") return preview("divider", "Divider")
  if (type === "img" || type === "image" || type === "media_embed") {
    return preview("media", "Image", asString(record.caption) || asString(record.alt) || asString(record.name))
  }

  const text = extractText(record)
  return text ? preview("body", "Content", text) : null
}

export function buildDraftPreview(data: Record<string, unknown>): DraftPreviewBlock[] {
  const candidates = data.version === 2 && Array.isArray(data.content) ? data.content.map(previewFromPlateNode) : []
  return candidates.filter((block): block is DraftPreviewBlock => block !== null).slice(0, MAX_PREVIEW_BLOCKS)
}
