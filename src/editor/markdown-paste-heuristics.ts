/** A deliberately conservative detector for a multi-block Markdown document. */
export function isClearlyStructuredMarkdown(markdown: string): boolean {
  const text = markdown.replace(/\r\n?/g, "\n").trim()
  if (!text) return false
  const hasCalloutOrCustom = /<\/?(?:callout|underleaf-[a-z0-9-]+)\b/i.test(text)
  if (hasCalloutOrCustom) return true
  if (!text.includes("\n")) return false
  const lines = text.split("\n")
  const hasHeading = lines.some((line) => /^ {0,3}#{1,6}\s+\S/.test(line))
  const listItems = lines.filter((line) => /^\s*(?:[-+*]|\d+[.)])\s+\S/.test(line)).length
  const hasQuote = lines.some((line) => /^\s*>\s?\S/.test(line))
  const hasFence = lines.some((line) => /^\s*(`{3,}|~{3,})/.test(line))
  const hasRule = lines.some((line) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line))
  const hasTable = lines.some((line, index) => /\|/.test(line) && /^\s*\|?\s*:?-+:?/.test(lines[index + 1] ?? ""))
  const hasDisplayMath = lines.filter((line) => /^\s*\$\$\s*$/.test(line)).length >= 2 || lines.some((line) => /^\s*\$\$.+?\$\$\s*$/.test(line))
  return hasHeading || listItems >= 2 || hasQuote || hasFence || hasRule || hasTable || hasDisplayMath
}

/** Raw HTML and MDX are deliberately preserved as literal pasted text. Callouts
 * and Underleaf custom blocks are the allowlisted Underleaf extensions. */
export function hasUnsafeMarkdownPasteSyntax(markdown: string): boolean {
  if (/^\s*(?:import\s+(?:(?:[\w*\s{},]+from\s+)?['"][^'"]+['"]|['"][^'"]+['"])|export\s+(?:default|const|let|var|function|class|type|interface)\s)/m.test(markdown)) return true
  const tags = markdown.match(/<\/?([A-Za-z][\w-]*)\b[^>]*>/g) ?? []
  return tags.some((tag) => !/<\/?(?:callout|underleaf-[a-z0-9-]+)\b/i.test(tag))
}
