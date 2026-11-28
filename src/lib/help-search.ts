import { guideContent, type ContentBlock } from "./help-content"
import { createFuzzyIndex } from "@/lib/fuzzy-search"

export interface SearchResult {
  topic: string
  topicTitle: string
  sectionHeading: string
  sectionSlug: string
  snippet: string
}

export function extractText(block: ContentBlock): string {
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
    case "callout":
      return block.text
    case "shortcut-table":
      return block.shortcuts.map((s) => `${s.keys} ${s.action} ${s.context || ""}`).join(" ")
    case "code":
      return block.text
    default:
      return ""
  }
}

import slugify from "@sindresorhus/slugify"
export { slugify }

interface SearchItem {
  topic: string
  topicTitle: string
  sectionHeading: string
  sectionSlug: string
  sectionText: string
  contentText: string
}

const searchIndex: SearchItem[] = Object.entries(guideContent).flatMap(([topic, entry]) =>
  entry.sections.map((section) => ({
    topic,
    topicTitle: entry.title,
    sectionHeading: section.heading,
    sectionSlug: slugify(section.heading),
    sectionText: section.heading,
    contentText: section.content.map(extractText).join(" "),
  })),
)

const fuse = createFuzzyIndex<SearchItem>(searchIndex, [
  { name: "sectionText", weight: 2 },
  { name: "contentText", weight: 1 },
])

function truncateMatch(fullText: string, matchIndices: ReadonlyArray<readonly [number, number]>, contextChars = 60): string {
  if (matchIndices.length === 0) return fullText.slice(0, contextChars * 2)
  const [startIdx] = matchIndices[0]
  const start = Math.max(0, startIdx - contextChars)
  const end = Math.min(fullText.length, Math.max(...matchIndices.map(([, e]) => e)) + contextChars)
  let snippet = fullText.slice(start, end)
  if (start > 0) snippet = "…" + snippet
  if (end < fullText.length) snippet = snippet + "…"
  return snippet
}

export function searchHelpContent(query: string): SearchResult[] {
  const q = query.trim()
  if (!q) return []

  return fuse.search(q).map((r) => {
    const item = r.item
    let snippet = item.sectionText
    if (r.matches && r.matches.length > 0) {
      const first = r.matches[0]
      snippet = truncateMatch(first.value ?? first.key ?? "", first.indices)
    }
    return {
      topic: item.topic,
      topicTitle: item.topicTitle,
      sectionHeading: item.sectionHeading,
      sectionSlug: item.sectionSlug,
      snippet,
    }
  })
}
