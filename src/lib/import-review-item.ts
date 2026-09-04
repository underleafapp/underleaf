import type { ImportItem } from "@/lib/import-model"

export const IMPORT_ITEM_LABELS: Record<ImportItem["kind"], string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  list: "List",
  code: "Code",
  math: "Math",
  table: "Table",
  image: "Image",
  blockquote: "Quote",
  footnote: "Footnote",
  hr: "Divider",
  pagebreak: "Page break",
}

export function importItemPreview(item: ImportItem): string {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return item.items.join(" · ")
    case "code": return item.code.split("\n")[0] ?? ""
    case "math": return item.expression
    case "table": return `${item.rows.length} row(s) · ${item.headers.length || item.rows[0]?.length || 0} column(s)`
    case "image": return item.caption || "Embedded figure"
    case "blockquote": return item.text
    case "footnote": return item.text
    case "hr": return "Horizontal divider"
    case "pagebreak": return "Preserve source page break"
  }
}

export function importItemEditableValue(item: ImportItem): string | null {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return item.items.join("\n")
    case "code": return item.code
    case "math": return item.expression
    case "table": return [...(item.headers.length > 0 ? [item.headers] : []), ...item.rows].map((row) => row.join("\t")).join("\n")
    case "image": return item.caption ?? ""
    case "blockquote": return item.text
    case "footnote": return item.text
    default: return null
  }
}

export function withImportItemText(item: ImportItem, value: string): ImportItem {
  switch (item.kind) {
    case "heading": return { ...item, text: value }
    case "paragraph": return { ...item, text: value }
    case "list": return { ...item, items: value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) }
    case "code": return { ...item, code: value }
    case "math": return { ...item, expression: value }
    case "table": {
      const rows = value.split(/\r?\n/).filter((line) => line.trim() !== "").map((line) => line.split("\t"))
      if (rows.length === 0) {
        return { ...item, headers: [], rows: [] }
      }
      if (item.headers.length > 0) {
        if (rows.length > 1) {
          return { ...item, headers: rows.shift() ?? [], rows }
        }
        if (item.rows.length > 0) {
          return { ...item, headers: [], rows }
        }
        return { ...item, headers: rows[0], rows: [] }
      }
      return { ...item, headers: [], rows }
    }
    case "image": return { ...item, caption: value.trim() || undefined }
    case "blockquote": return { ...item, text: value }
    case "footnote": return { ...item, text: value }
    default: return item
  }
}

export function importConfidenceTone(confidence: ImportItem["confidence"]): string {
  switch (confidence) {
    case "high": return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
    case "medium": return "bg-amber-500/10 text-amber-600 dark:text-amber-400"
    case "low": return "bg-red-500/10 text-red-600 dark:text-red-400"
  }
}

export function importConfidenceLabel(confidence: ImportItem["confidence"]): string {
  switch (confidence) {
    case "high": return "High confidence"
    case "medium": return "Medium confidence"
    case "low": return "Check this"
  }
}
