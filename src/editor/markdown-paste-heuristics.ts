/** A deliberately conservative detector for a multi-block Markdown document. */
export function isClearlyStructuredMarkdown(markdown: string): boolean {
  const text = markdown.replace(/\r\n?/g, "\n").trim()
  if (!text || !text.includes("\n")) return false
  const lines = text.split("\n")
  const hasHeading = lines.some((line) => /^ {0,3}#{1,6}\s+\S/.test(line))
  const listItems = lines.filter((line) => /^\s*(?:[-+*]|\d+[.)])\s+\S/.test(line)).length
  const hasQuote = lines.some((line) => /^\s*>\s?\S/.test(line))
  const hasFence = lines.some((line) => /^\s*(`{3,}|~{3,})/.test(line))
  const hasRule = lines.some((line) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line))
  const hasTable = lines.some((line, index) => /\|/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] ?? ""))
  const hasDisplayMath = lines.filter((line) => /^\s*\$\$\s*$/.test(line)).length >= 2
  return hasHeading || listItems >= 2 || hasQuote || hasFence || hasRule || hasTable || hasDisplayMath
}

/** Raw HTML and MDX are deliberately preserved as literal pasted text. The
 * existing callout syntax is the lone allowlisted Underleaf extension. */
export function hasUnsafeMarkdownPasteSyntax(markdown: string): boolean {
  if (/^\s*(?:import|export)\s/m.test(markdown)) return true
  const tags = markdown.match(/^\s*<\/?([A-Za-z][\w-]*)\b[^>]*>/gm) ?? []
  return tags.some((tag) => !/^\s*<\/?callout\b/i.test(tag))
}
