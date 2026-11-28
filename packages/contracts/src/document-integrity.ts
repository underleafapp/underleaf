import { DOCUMENT_POLICY } from "./config/policy"

export interface IntegrityIssue { path: Array<string | number>; message: string }

/** Validate opaque passthrough data as well as the structural Plate nodes. */
export function documentIntegrityIssues(value: unknown): IntegrityIssue[] {
  const issues: IntegrityIssue[] = []
  const seen = new WeakSet<object>()
  function visit(item: unknown, path: Array<string | number>): void {
    if (path.length > DOCUMENT_POLICY.maxDepth * 2 + 10) { issues.push({ path, message: "Document data is nested too deeply" }); return }
    if (item === undefined) return // optional properties are omitted by JSON
    if (typeof item === "number" && !Number.isFinite(item)) {
      issues.push({ path, message: "Document numbers must be finite" }); return
    }
    if (typeof item === "function" || typeof item === "symbol" || typeof item === "bigint") {
      issues.push({ path, message: "Document data must be JSON serializable" }); return
    }
    if (item === null || typeof item !== "object") return
    if (seen.has(item)) { issues.push({ path, message: "Document data must not contain cycles" }); return }
    if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) {
      issues.push({ path, message: "Document data must contain plain JSON objects" }); return
    }
    seen.add(item)
    if (Array.isArray(item)) {
      for (let index = 0; index < item.length; index++) {
        if (!(index in item) || item[index] === undefined) issues.push({ path: [...path, index], message: "Document arrays cannot contain missing values" })
      }
    }
    const node = item as Record<string, unknown>
    if (typeof node.text === "string" && (node.type !== undefined || node.children !== undefined)) {
      issues.push({ path, message: "Text leaves cannot also be elements" })
    }
    if (Array.isArray(node.children)) {
      const grammar: Record<string, string[]> = {
        table: ["tr", "table_row"], tr: ["td", "th", "table_cell", "table_header_cell"],
        table_row: ["td", "th", "table_cell", "table_header_cell"], column_group: ["column"],
      }
      const allowed = typeof node.type === "string" ? grammar[node.type] : undefined
      if (allowed && node.children.some(child => !child || typeof child !== "object" || !allowed.includes((child as { type: string }).type))) {
        issues.push({ path: [...path, "children"], message: `Invalid children for ${node.type}` })
      }
    }
    if (["img", "video", "audio", "file", "media_embed"].includes(String(node.type))) {
      if (node.url !== undefined && (typeof node.url !== "string" || /^blob:/i.test(node.url))) {
        issues.push({ path: [...path, "url"], message: "Media requires a durable string URL" })
      }
      if (node.caption !== undefined && typeof node.caption !== "string" && !Array.isArray(node.caption)) {
        issues.push({ path: [...path, "caption"], message: "Invalid media caption" })
      }
      if (Array.isArray(node.caption) && node.caption.some(child => !child || typeof child !== "object"
        || !(typeof child.text === "string" || (typeof child.type === "string" && Array.isArray(child.children))))) {
        issues.push({ path: [...path, "caption"], message: "Media captions must contain text or elements" })
      }
    }
    for (const [key, child] of Object.entries(item)) visit(child, [...path, Array.isArray(item) ? Number(key) : key])
    seen.delete(item)
  }
  visit(value, [])
  if (!issues.length && new TextEncoder().encode(JSON.stringify(value)).byteLength > DOCUMENT_POLICY.maxDataBytes) {
    issues.push({ path: [], message: "Document exceeds the supported size limit" })
  }
  return issues
}

export function detachDocumentData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
