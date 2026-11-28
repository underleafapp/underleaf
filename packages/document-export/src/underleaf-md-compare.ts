import { isRecord, type Json } from "./underleaf-md-shared"

/**
 * Canonical form used to decide whether a block survived Markdown unchanged.
 * It ignores what the Markdown codec legitimately normalizes: nested element
 * IDs (regenerated), list numbering that is implied by position, unchecked
 * todo state, empty captions and empty text leaves.
 */

const DROPPED_BLOCK_KEYS = new Set(["listStart", "listRestartPolite"])

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]))
}

function normalizeChildren(children: unknown[]): unknown[] {
  const result: unknown[] = []
  for (const child of children) {
    const last = result[result.length - 1]
    if (isRecord(child) && typeof child.text === "string") {
      const { text, ...marks } = child
      if (isRecord(last) && typeof last.text === "string") {
        const { text: lastText, ...lastMarks } = last
        if (JSON.stringify(sortKeys(marks)) === JSON.stringify(sortKeys(lastMarks))) {
          result[result.length - 1] = { ...lastMarks, text: lastText + text }
          continue
        }
      }
    }
    result.push(child)
  }
  const nonEmpty = result.filter((child) => !(isRecord(child) && child.text === ""))
  return nonEmpty.length ? nonEmpty : [{ text: "" }]
}

function captionText(value: unknown): string {
  if (typeof value === "string") return value
  if (Array.isArray(value)) return value.map(captionText).join("")
  return isRecord(value) && typeof value.text === "string" ? value.text : ""
}

function normalize(node: unknown, top: boolean): unknown {
  if (!isRecord(node)) return node
  if (typeof node.text === "string") return node
  const next: Json = {}
  for (const [key, value] of Object.entries(node)) {
    if (value === undefined || value === null) continue
    if (key === "id" && !top) continue
    if (DROPPED_BLOCK_KEYS.has(key)) continue
    if (key === "checked" && value === false) continue
    if ((key === "meta" || key === "lang") && value === "") continue
    if (key === "preview" && value === node.url) continue
    if (key === "caption") {
      const text = captionText(value)
      if (text) next.caption = [{ text }]
      continue
    }
    if ((key === "form" && (value === "normal" || value === "full"))) continue
    next[key] = key === "children" && Array.isArray(value) ? normalizeChildren(value.map((child) => normalize(child, false))) : value
  }
  return next
}

export function canonicalBlock(node: unknown): string {
  return JSON.stringify(sortKeys(normalize(node, true)))
}
