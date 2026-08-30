import { marked, type Token } from "marked"

type PlateLeaf = {
  text: string
  [key: string]: unknown
}

type PlateElement = {
  id: string
  type: string
  children: Array<PlateElement | PlateLeaf>
  [key: string]: unknown
}

type ParseState = {
  prefix: string
  counter: number
}

type Marks = Record<string, boolean>

function nextId(state: ParseState, type: string): string {
  state.counter += 1
  return `${state.prefix}-${type}-${state.counter}`
}

function leaf(text: unknown, marks: Marks = {}): PlateLeaf {
  return { text: typeof text === "string" ? text : String(text ?? ""), ...marks }
}

function element(state: ParseState, type: string, children: Array<PlateElement | PlateLeaf>, props: Record<string, unknown> = {}): PlateElement {
  return { id: nextId(state, type), type, ...props, children }
}

function inlineTokens(tokens: Token[] | undefined, state: ParseState, marks: Marks = {}): Array<PlateElement | PlateLeaf> {
  const result: Array<PlateElement | PlateLeaf> = []
  for (const rawToken of tokens ?? []) {
    const token = rawToken as Token & Record<string, unknown>
    switch (token.type) {
      case "text":
        if (Array.isArray(token.tokens) && token.tokens.length > 0) {
          result.push(...inlineTokens(token.tokens as Token[], state, marks))
        } else {
          result.push(leaf(token.text, marks))
        }
        break
      case "strong":
        result.push(...inlineTokens(token.tokens as Token[] | undefined, state, { ...marks, bold: true }))
        break
      case "em":
        result.push(...inlineTokens(token.tokens as Token[] | undefined, state, { ...marks, italic: true }))
        break
      case "del":
        result.push(...inlineTokens(token.tokens as Token[] | undefined, state, { ...marks, strikethrough: true }))
        break
      case "codespan":
        result.push(leaf(token.text, { ...marks, code: true }))
        break
      case "link":
        result.push(element(state, "a", inlineTokens(token.tokens as Token[] | undefined, state, marks), { url: typeof token.href === "string" ? token.href : "" }))
        break
      case "br":
        result.push(leaf("\n", marks))
        break
      case "image":
        result.push(leaf(token.text || token.title || "", marks))
        break
      case "escape":
      case "tag":
        result.push(leaf(token.text ?? token.raw ?? "", marks))
        break
      default:
        if (typeof token.text === "string" || typeof token.raw === "string") {
          result.push(leaf(token.text ?? token.raw, marks))
        }
    }
  }
  return result.length > 0 ? result : [leaf("")]
}

function textFromToken(token: Token & Record<string, unknown>): string {
  return typeof token.text === "string" ? token.text : typeof token.raw === "string" ? token.raw : ""
}

function codeBlock(state: ParseState, token: Token & Record<string, unknown>): PlateElement {
  const text = textFromToken(token).replace(/^\n+|\n+$/g, "")
  return element(state, "code_block", text.split("\n").map((line) => element(state, "code_line", [leaf(line)])), {
    lang: typeof token.lang === "string" ? token.lang : "text",
  })
}

function listBlocks(state: ParseState, token: Token & Record<string, unknown>, level: number): PlateElement[] {
  const ordered = token.ordered === true
  const items = Array.isArray(token.items) ? token.items as Array<Token & Record<string, unknown>> : []
  const hasTasks = items.some((item) => typeof item.checked === "boolean")
  const listStyleType = hasTasks ? "todo" : ordered ? "decimal" : "disc"
  return items.flatMap((item, itemIndex) => {
    const itemTokens = Array.isArray(item.tokens) ? item.tokens as Token[] : []
    const paragraph = itemTokens.find((child) => (child as Token).type === "paragraph") as (Token & Record<string, unknown>) | undefined
    const inline = paragraph
      ? inlineTokens(paragraph.tokens as Token[] | undefined, state)
      : [leaf(item.text ?? "")]
    const props: Record<string, unknown> = {
      indent: level + 1,
      listStyleType,
    }
    if (typeof item.checked === "boolean") props.checked = item.checked
    if (ordered && itemIndex === 0 && Number.isInteger(token.start)) props.listStart = token.start
    const blocks: PlateElement[] = [element(state, "p", inline, props)]
    for (const child of itemTokens) {
      if (child.type === "list") blocks.push(...listBlocks(state, child as Token & Record<string, unknown>, level + 1))
    }
    return blocks
  })
}

function blockTokens(tokens: Token[] | undefined, state: ParseState): PlateElement[] {
  const blocks: PlateElement[] = []
  for (const rawToken of tokens ?? []) {
    const token = rawToken as Token & Record<string, unknown>
    switch (token.type) {
      case "paragraph":
        blocks.push(element(state, "p", inlineTokens(token.tokens as Token[] | undefined, state)))
        break
      case "heading": {
        const depth = Math.max(1, Math.min(6, Number(token.depth) || 1))
        blocks.push(element(state, `h${depth}`, inlineTokens(token.tokens as Token[] | undefined, state)))
        break
      }
      case "blockquote":
        blocks.push(element(state, "blockquote", blockTokens(token.tokens as Token[] | undefined, state)))
        break
      case "code":
        blocks.push(codeBlock(state, token))
        break
      case "list":
        blocks.push(...listBlocks(state, token, 0))
        break
      case "hr":
        blocks.push(element(state, "hr", [leaf("")]))
        break
      case "html":
        if (textFromToken(token).trim()) blocks.push(element(state, "p", [leaf(textFromToken(token))]))
        break
      case "space":
        break
      default:
        if (textFromToken(token).trim()) blocks.push(element(state, "p", [leaf(textFromToken(token))]))
    }
  }
  return blocks
}

/** Parse Markdown at a template boundary into native Plate nodes and marks. */
export function markdownToPlateNodes(markdown: string, prefix: string): PlateElement[] {
  const state: ParseState = { prefix, counter: 0 }
  return blockTokens(marked.lexer(markdown), state)
}
