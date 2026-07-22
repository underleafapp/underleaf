import mammoth from "mammoth"
import TurndownService from "turndown"

const turndownService = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
  bulletListMarker: "-",
})

turndownService.addRule("strikethrough", {
  filter: (node) => ["s", "del", "strike"].includes(node.nodeName.toLowerCase()),
  replacement: (content) => `~~${content}~~`,
})

turndownService.addRule("underline", {
  filter: "u",
  replacement: (content) => `<u>${content}</u>`,
})

export interface DocxSection {
  heading: string
  content: string
}

export interface DocxExtractionResult {
  sections: DocxSection[]
  title: string
}

function splitByHeadings(md: string): DocxSection[] {
  const headingRegex = /^(#{1,6})\s+(.+)$/gm
  const sections: DocxSection[] = []
  let lastIndex = 0
  let lastHeading = ""

  let match: RegExpExecArray | null
  while ((match = headingRegex.exec(md)) !== null) {
    const headingText = match[2].trim()
    const contentBefore = md.slice(lastIndex, match.index).trim()

    if (lastHeading) {
      sections.push({ heading: lastHeading, content: contentBefore })
    } else if (contentBefore) {
      sections.push({ heading: "", content: contentBefore })
    }

    lastHeading = headingText
    lastIndex = match.index + match[0].length
  }

  const remaining = md.slice(lastIndex).trim()
  if (lastHeading) {
    sections.push({ heading: lastHeading, content: remaining })
  } else if (remaining) {
    sections.push({ heading: "", content: remaining })
  }

  return sections
}

export async function extractDocx(file: File): Promise<DocxExtractionResult> {
  const arrayBuffer = await file.arrayBuffer()

  const result = await mammoth.convertToHtml({ arrayBuffer })
  const html = result.value
  const md = turndownService.turndown(html)

  const sections = splitByHeadings(md)

  const title = file.name.replace(/\.docx$/i, "")

  return {
    sections: sections.length > 0 ? sections : [{ heading: title, content: md }],
    title,
  }
}
