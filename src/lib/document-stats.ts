import type { Block } from "@/types/block"

const WORD_KEYS = [
  "heading",
  "content",
  "code",
  "text",
  "question",
  "solution",
  "description",
  "body",
  "expression",
  "caption",
  "title",
] as const

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

export function countDocumentWords(blocks: Block[]): number {
  let words = 0
  for (const block of blocks) {
    const data = block.data as Record<string, unknown>
    for (const key of WORD_KEYS) {
      const value = data[key]
      if (typeof value === "string" && value.trim()) words += countWords(value)
    }
    if (Array.isArray(data.items)) {
      for (const item of data.items as unknown[]) {
        if (typeof item === "string") words += countWords(item)
        else if (item && typeof item === "object") {
          const text = (item as Record<string, unknown>).text
          if (typeof text === "string") words += countWords(text)
        }
      }
    }
    if (Array.isArray(data.headers)) {
      for (const header of data.headers as unknown[]) {
        if (typeof header === "string") words += countWords(header)
      }
    }
    if (Array.isArray(data.rows)) {
      for (const row of data.rows as unknown[]) {
        if (!Array.isArray(row)) continue
        for (const cell of row) {
          if (typeof cell === "string") words += countWords(cell)
        }
      }
    }
  }
  return words
}
