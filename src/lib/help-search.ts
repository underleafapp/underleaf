import { guideContent, type ContentBlock } from "./help-content"

export interface SearchResult {
  topic: string
  topicTitle: string
  sectionHeading: string
  sectionSlug: string
  snippet: string
}

function extractText(block: ContentBlock): string {
  switch (block.type) {
    case "p":
      return block.text
    case "ul":
      return block.items.join(" ")
    case "kbd-list":
      return block.items.map((i) => `${i.key} ${i.desc}`).join(" ")
    case "badges":
      return block.items.join(" ")
    case "separator":
      return ""
  }
}

function truncateMatch(text: string, query: string, contextChars = 60): string {
  const lower = text.toLowerCase()
  const idx = lower.indexOf(query.toLowerCase())
  if (idx === -1) return text.slice(0, contextChars * 2)

  const start = Math.max(0, idx - contextChars)
  const end = Math.min(text.length, idx + query.length + contextChars)
  let snippet = text.slice(start, end)
  if (start > 0) snippet = "…" + snippet
  if (end < text.length) snippet = snippet + "…"
  return snippet
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
}

export function searchHelpContent(query: string): SearchResult[] {
  const q = query.toLowerCase().trim()
  if (!q) return []

  const results: SearchResult[] = []

  for (const [topic, entry] of Object.entries(guideContent)) {
    for (const section of entry.sections) {
      const sectionSlug = slugify(section.heading)
      const sectionLower = section.heading.toLowerCase()

      if (sectionLower.includes(q)) {
        results.push({
          topic,
          topicTitle: entry.title,
          sectionHeading: section.heading,
          sectionSlug,
          snippet: section.heading,
        })
        continue
      }

      for (const block of section.content) {
        const text = extractText(block)
        if (text.toLowerCase().includes(q)) {
          results.push({
            topic,
            topicTitle: entry.title,
            sectionHeading: section.heading,
            sectionSlug,
            snippet: truncateMatch(text, q),
          })
          break
        }
      }
    }
  }

  return results
}
