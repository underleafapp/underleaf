/**
 * Markdown copies of the website's pages, for agents and for the HTML that crawlers
 * without JavaScript read (`scripts/build-site.tsx`). Built from the same content the
 * pages render, so the two never drift.
 */
import type { ContentBlock } from "@/lib/help-content"
import type { BlogPost } from "@/lib/blog-content"

function codeFence(text: string): string {
  const fence = text.includes("```") ? "````" : "```"
  const language = /^\s*[{[]/.test(text) ? "json" : "sh"
  return `${fence}${language}\n${text}\n${fence}`
}

/** Plain text in Markdown: a backslash before punctuation (a Windows path) stays a backslash. */
function text(value: string): string {
  return value.replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
}

/** One Help Center block as Markdown. */
export function helpBlockMarkdown(block: ContentBlock): string {
  switch (block.type) {
    case "p":
      return text(block.text)
    case "ul":
    case "badges":
      return block.items.map((item) => `- ${text(item)}`).join("\n")
    case "kbd-list":
      return block.items.map((item) => `- \`${item.key}\`: ${item.desc}`).join("\n")
    case "shortcut-table":
      return block.shortcuts.map((shortcut) => `- \`${shortcut.keys}\`: ${shortcut.action}${shortcut.context ? ` (${shortcut.context})` : ""}`).join("\n")
    case "separator":
      return "---"
    case "callout": {
      const label = block.variant === "warning" ? "Heads up" : block.variant === "tip" ? "Tip" : "Note"
      return `> **${label}:** ${text(block.text)}`
    }
    case "code":
      return codeFence(block.text)
  }
}

export function helpGuideMarkdown(guide: { title: string; sections: Array<{ heading: string; content: ContentBlock[] }> }, description?: string): string {
  const parts = [`# ${guide.title}`]
  if (description) parts.push(description)
  for (const section of guide.sections) {
    parts.push(`## ${section.heading}`)
    for (const block of section.content) parts.push(helpBlockMarkdown(block))
  }
  return parts.join("\n\n")
}

/** A blog post's Markdown blocks (component blocks are pictures and are left out). */
export function blogPostMarkdown(post: BlogPost): string {
  const body = post.blocks.flatMap((block) => (block.type === "md" ? [block.content.trim()] : []))
  return [`# ${post.title}`, `_${post.date}_`, ...body].join("\n\n")
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", "#39": "'", "#x27": "'", nbsp: " " }

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, name: string) => ENTITIES[name] ?? "")
}

/**
 * The legal pages' static HTML (paragraphs, lists, headings, strong, code and links)
 * as Markdown. Their content is plain prose, so a small converter is enough.
 */
export function proseHtmlToMarkdown(html: string): string {
  const inline = (fragment: string) => decode(
    fragment
      .replace(/<strong>([\s\S]*?)<\/strong>/g, "**$1**")
      .replace(/<em>([\s\S]*?)<\/em>/g, "_$1_")
      .replace(/<code>([\s\S]*?)<\/code>/g, "`$1`")
      .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, "[$2]($1)")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  )
  const blocks: string[] = []
  const pattern = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>|<p>([\s\S]*?)<\/p>|<ul>([\s\S]*?)<\/ul>|<ol>([\s\S]*?)<\/ol>/g
  for (const match of html.matchAll(pattern)) {
    if (match[1]) blocks.push(`${"#".repeat(Number(match[1]))} ${inline(match[2])}`)
    else if (match[3] !== undefined) blocks.push(inline(match[3]))
    else {
      const ordered = match[5] !== undefined
      const items = [...(match[4] ?? match[5]).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((item, index) => `${ordered ? `${index + 1}.` : "-"} ${inline(item[1])}`)
      blocks.push(items.join("\n"))
    }
  }
  return blocks.join("\n\n")
}
