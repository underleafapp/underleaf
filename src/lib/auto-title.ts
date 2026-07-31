import type { Block } from "@/types/block"
import type { AppendixBlockData, BlockquoteBlockData, CalloutBlockData, CodeBlockData, CoverBlockData, DefinitionBlockData, ImageBlockData, MathBlockData, SectionBlockData } from "@/types/block"
import { getApiUrl } from "@/lib/api-url"

export const MAX_TITLE_SNIPPETS = 5
export const MAX_SNIPPET_CHARS = 300

export interface AutoTitleSnippet {
  kind: "text" | "image"
  text: string
}

const DEFAULT_TITLE_PATTERN = /^(untitled document|untitled|document \d+)$/i

export function isDefaultTitle(title: string): boolean {
  const t = (title ?? "").trim()
  if (!t) return true
  return DEFAULT_TITLE_PATTERN.test(t)
}

function truncate(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1).trimEnd()}…`
}

function extractBlockText(block: Block): string | null {
  switch (block.type) {
    case "cover": {
      const data = block.data as CoverBlockData
      return data.title || null
    }
    case "section": {
      const data = block.data as SectionBlockData
      return [data.heading, data.content].filter((v) => v.trim().length > 0).join(" — ") || null
    }
    case "code": {
      const data = block.data as CodeBlockData
      return data.code || null
    }
    case "math": {
      const data = block.data as MathBlockData
      return data.equation || null
    }
    case "blockquote": {
      const data = block.data as BlockquoteBlockData
      return data.quote || null
    }
    case "callout": {
      const data = block.data as CalloutBlockData
      return data.content || null
    }
    case "definition": {
      const data = block.data as DefinitionBlockData
      return [data.term, data.definition].filter((v) => v.trim().length > 0).join(" — ") || null
    }
    case "appendix": {
      const data = block.data as AppendixBlockData
      return [data.title, data.content].filter((v) => v.trim().length > 0).join(" — ") || null
    }
    default:
      return null
  }
}

export function collectTitleSnippets(blocks: Block[], max: number = MAX_TITLE_SNIPPETS): AutoTitleSnippet[] {
  const snippets: AutoTitleSnippet[] = []
  for (const block of blocks) {
    if (snippets.length >= max) break
    if (block.disabled) continue
    if (block.type === "image") {
      const description = (block.data as ImageBlockData).description
      const text = truncate(description ?? "", MAX_SNIPPET_CHARS)
      if (text) snippets.push({ kind: "image", text })
      continue
    }
    const text = truncate(extractBlockText(block) ?? "", MAX_SNIPPET_CHARS)
    if (text) snippets.push({ kind: "text", text })
  }
  return snippets
}

export async function maybeAutoTitle(
  blocks: Block[],
  options?: { signal?: AbortSignal }
): Promise<string | null> {
  const snippets = collectTitleSnippets(blocks)
  if (snippets.length === 0) return null

  try {
    const res = await fetch(getApiUrl("/api/title"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snippets }),
      signal: options?.signal,
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => null)) as { title?: unknown } | null
    const title = typeof data?.title === "string" ? data.title.trim() : ""
    return title || null
  } catch {
    return null
  }
}
