import { marked, type Token, type Tokens } from "marked"

const MATH_PLACEHOLDER = "\x00MATH\x00"
const DISPLAY_MATH_PLACEHOLDER = "\x00DMATH\x00"

function escapeLatex(text: string): string {
  return text
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/_/g, "\\_")
    .replace(/&/g, "\\&")
    .replace(/%/g, "\\%")
    .replace(/\$/g, "\\$")
    .replace(/#/g, "\\#")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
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

function restoreMath(latex: string, mathBlocks: string[], displayMathBlocks: string[]): string {
  let result = latex
  let mi = 0
  let di = 0
  result = result.replace(new RegExp(DISPLAY_MATH_PLACEHOLDER, "g"), () => `$$${displayMathBlocks[di++]}$`)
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
      return escapeLatex(t.text)
    }
    case "strong":
      return `\\textbf{${renderInline((token as Tokens.Strong).tokens)}}`
    case "em":
      return `\\textit{${renderInline((token as Tokens.Em).tokens)}}`
    case "codespan":
      return `\\texttt{${escapeLatex((token as Tokens.Codespan).text)}}`
    case "link":
      return `\\href{${escapeLatex((token as Tokens.Link).href)}}{${renderInline((token as Tokens.Link).tokens)}}`
    case "image":
      return `\\includegraphics{${escapeLatex((token as Tokens.Image).href)}}`
    case "del":
      return `\\textbf{~~${renderInline((token as Tokens.Del).tokens)}~~}`
    default:
      return escapeLatex((token as any).text || (token as any).raw || "")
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
      const depth = Math.min(heading.depth, 3)
      const cmd = ["section", "subsection", "subsubsection"][depth - 1]
      return `\\${cmd}*{${content}}\n\n`
    }
    case "code": {
      const code = token as Tokens.Code
      const lang = code.lang || "text"
      return `\\begin{lstlisting}[language=${lang}]\n${code.text}\n\\end{lstlisting}\n\n`
    }
    case "list": {
      const list = token as Tokens.List
      const env = list.ordered ? "enumerate" : "itemize"
      const items = list.items
        .map((item) => {
          const text = item.tokens ? item.tokens.map(renderInlineToken).join("") : escapeLatex(item.text)
          return `\\item ${text.trim()}`
        })
        .join("\n")
      return `\\begin{${env}}\n${items}\n\\end{${env}}\n\n`
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote
      const content = bq.tokens.map(renderBlock).join("")
      return `\\begin{quote}\n${content.trim()}\n\\end{quote}\n\n`
    }
    case "hr":
      return "\\hrulefill\n\n"
    case "space":
      return ""
    default:
      return ""
  }
}

function renderBlockList(tokens: Token[]): string {
  let out = ""
  for (const token of tokens) {
    if (token.type === "list_item") {
      const item = token as Tokens.ListItem
      const text = item.tokens ? item.tokens.map(renderInlineToken).join("") : escapeLatex(item.text)
      out += text + " "
    } else if (token.type === "list") {
      const list = token as Tokens.List
      const env = list.ordered ? "enumerate" : "itemize"
      const items = list.items
        .map((item) => {
          const text = item.tokens ? item.tokens.map(renderInlineToken).join("") : escapeLatex(item.text)
          return `\\item ${text.trim()}`
        })
        .join("\n")
      out += `\\begin{${env}}\n${items}\n\\end{${env}}`
    } else {
      out += renderInlineToken(token)
    }
  }
  return out.trim()
}

export function renderMarkdown(md: string): string {
  if (!md || !md.trim()) return ""
  const { text, mathBlocks, displayMathBlocks } = protectMath(md)
  const tokens = marked.lexer(text)
  const rendered = tokens.map(renderBlock).join("").trim()
  return restoreMath(rendered, mathBlocks, displayMathBlocks)
}
