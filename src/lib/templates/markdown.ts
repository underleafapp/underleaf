import { marked, type Token, type Tokens } from "marked"

const MATH_PLACEHOLDER = "\x00MATH\x00"
const DISPLAY_MATH_PLACEHOLDER = "\x00DMATH\x00"
const UL_START = "\x00UL\x00"
const UL_END = "\x00/UL\x00"

function escapeTypst(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/#/g, "\\#")
    .replace(/\$/g, "\\$")
}

function protectMath(md: string): { text: string; mathBlocks: string[]; displayMathBlocks: string[] } {
  const mathBlocks: string[] = []
  const displayMathBlocks: string[] = []

  let text = md.replace(/\$\$(.+?)\$\$/gs, (_, m: string) => {
    displayMathBlocks.push(m)
    return DISPLAY_MATH_PLACEHOLDER
  })

  text = text.replace(/\$(.+?)\$/g, (_, m: string) => {
    mathBlocks.push(m)
    return MATH_PLACEHOLDER
  })

  return { text, mathBlocks, displayMathBlocks }
}

function restoreMath(typst: string, mathBlocks: string[], displayMathBlocks: string[]): string {
  let result = typst
  let mi = 0
  let di = 0
  result = result.replace(new RegExp(DISPLAY_MATH_PLACEHOLDER, "g"), () => `$\n${displayMathBlocks[di++]}\n$`)
  result = result.replace(new RegExp(MATH_PLACEHOLDER, "g"), () => `$${mathBlocks[mi++]}$`)
  return result
}

function renderInline(tokens: Token[]): string {
  return tokens.map(renderInlineToken).join("")
}

function renderInlineToken(token: Token): string {
  switch (token.type) {
    case "text": {
      const t = token as Tokens.Text
      if (t.tokens && t.tokens.length > 0) return renderInline(t.tokens)
      return escapeTypst(t.text)
    }
    case "strong": {
      const content = renderInline((token as Tokens.Strong).tokens)
      if (!content.trim()) return ""
      return `*${content}*`
    }
    case "em": {
      const content = renderInline((token as Tokens.Em).tokens)
      if (!content.trim()) return ""
      return `_${content}_`
    }
    case "codespan":
      return `\`${(token as Tokens.Codespan).text}\``
    case "link":
      return `#link("${escapeTypst((token as Tokens.Link).href)}")[${renderInline((token as Tokens.Link).tokens)}]`
    case "image":
      return `#image("${escapeTypst((token as Tokens.Image).href)}")`
    case "del":
      return `#strike[${renderInline((token as Tokens.Del).tokens)}]`
    default:
      return escapeTypst((token as any).text || (token as any).raw || "")
  }
}

function renderBlock(token: Token): string {
  switch (token.type) {
    case "paragraph": {
      const content = renderInline((token as Tokens.Paragraph).tokens)
      if (!content.trim()) return ""
      return `${content}\n\n`
    }
    case "heading": {
      const heading = token as Tokens.Heading
      const content = renderInline(heading.tokens)
      const depth = Math.min(heading.depth, 4)
      return `${"=".repeat(depth)} ${content}\n\n`
    }
    case "code": {
      const code = token as Tokens.Code
      const lang = code.lang || "text"
      const text = code.text.replace(/^\n+|\n+$/g, "")
      return `\`\`\`${lang}\n${text}\n\`\`\`\n\n`
    }
    case "list": {
      const list = token as Tokens.List
      const prefix = list.ordered ? "+ " : "- "
      const items = list.items
        .map((item) => {
          const text = item.tokens ? item.tokens.map(renderInlineToken).join("") : escapeTypst(item.text)
          return `${prefix}${text.trim()}`
        })
        .join("\n")
      return `${items}\n\n`
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote
      const content = bq.tokens.map(renderBlock).join("").trim()
      return `#block(fill: luma(245), inset: 8pt, width: 100%)[\n${content}\n]\n\n`
    }
    case "hr":
      return "#v(0.5em)\n#line(length: 100%, stroke: 0.5pt)\n#v(0.5em)\n\n"
    case "space":
      return ""
    default:
      return ""
  }
}

export function renderMarkdown(md: string): string {
  if (!md || !md.trim()) return ""
  const { text, mathBlocks, displayMathBlocks } = protectMath(md)
  const text2 = text
    .replace(/<u>/g, UL_START)
    .replace(/<\/u>/g, UL_END)
    .replace(/^\\---$/gm, "---")
  const tokens = marked.lexer(text2)
  const rendered = tokens.map(renderBlock).join("").trim()
  const withUnderline = rendered.replace(
    new RegExp(`${escapeRegex(UL_START)}(.*?)${escapeRegex(UL_END)}`, "gs"),
    (_, content) => `#underline[${content}]`
  )
  return restoreMath(withUnderline, mathBlocks, displayMathBlocks)
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
