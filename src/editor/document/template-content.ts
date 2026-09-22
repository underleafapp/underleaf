import type { Value } from "platejs"
import type { TemplateDefinition } from "@/types/template"

export interface TemplateNodeSeed {
  type: string
  name?: string
  overrides?: Record<string, unknown>
}

type TemplateInlineNode = Record<string, unknown>
type TemplatePlateNode = Record<string, unknown>
type TemplateLabel = { label?: string }

function hasSameMarks(node: TemplateInlineNode, marks: Record<string, boolean>): boolean {
  const previousMarks = Object.keys(node).filter((key) => key !== "text").sort()
  const nextMarks = Object.keys(marks).sort()
  return previousMarks.length === nextMarks.length && previousMarks.every((key, index) => key === nextMarks[index])
}

/**
 * Template callouts only need a small, deterministic Markdown subset. Keeping
 * this parser local is intentional: the full Markdown codec owns imports,
 * paste, and export and pulls the complete static Plate kit into the editor's
 * startup graph. Template declarations must stay cheap to construct because
 * they are also used by the document creation path.
 */
function parseTemplateInlineMarkdown(markdown: string): TemplateInlineNode[] {
  const nodes: TemplateInlineNode[] = []
  const tokenPattern = /(\*\*|__)(.+?)\1|(~~)(.+?)\3|(\*|_)(.+?)\5|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let cursor = 0

  const pushText = (text: string, marks?: Record<string, boolean>) => {
    if (!text) return
    const previous = nodes[nodes.length - 1]
    if (previous && typeof previous.text === "string" && !previous.type && hasSameMarks(previous, marks ?? {})) {
      previous.text += text
      return
    }
    nodes.push({ text, ...(marks ?? {}) })
  }

  const applyMark = (text: string, marks: Record<string, boolean>) => {
    // Inline marks in built-in templates are plain text. Parsing recursively
    // still preserves nested emphasis if a custom template uses it.
    const nested = parseTemplateInlineMarkdown(text)
    for (const node of nested) {
      if (typeof node.text === "string") Object.assign(node, marks)
      nodes.push(node)
    }
  }

  let match: RegExpExecArray | null
  while ((match = tokenPattern.exec(markdown))) {
    pushText(markdown.slice(cursor, match.index))
    if (match[1]) applyMark(match[2], { bold: true })
    else if (match[3]) applyMark(match[4], { strikethrough: true })
    else if (match[5]) applyMark(match[6], { italic: true })
    else if (match[7]) pushText(match[7], { code: true })
    else if (match[8]) {
      nodes.push({
        type: "a",
        url: match[9],
        target: "_blank",
        children: parseTemplateInlineMarkdown(match[8]),
      })
    }
    cursor = match.index + match[0].length
  }
  pushText(markdown.slice(cursor))
  return nodes.length > 0 ? nodes : [{ text: "" }]
}

function parseTemplateMarkdown(markdown: string): TemplateInlineNode[] {
  return markdown
    .split(/\n{2,}/)
    .map((paragraph) => ({
      type: "p",
      children: parseTemplateInlineMarkdown(paragraph),
    }))
}

function textChildren(value: unknown): Array<{ text: string }> {
  return [{ text: String(value ?? "") }]
}

function createSectionNodes(id: string, label: TemplateLabel, data: Record<string, unknown>): TemplatePlateNode[] {
  const heading = String(data.heading ?? data.title ?? "")
  const body = String(data.content ?? "")
  const nodes: TemplatePlateNode[] = []
  if (heading) nodes.push({ id: `${id}-heading`, type: `h${data.level ?? 1}`, ...label, children: textChildren(heading) })
  if (body || nodes.length === 0) nodes.push({ id: `${id}-body`, type: "p", ...label, children: textChildren(body) })
  return nodes
}

function createTableNode(id: string, label: TemplateLabel, data: Record<string, unknown>): TemplatePlateNode {
  const headers = Array.isArray(data.headers) ? data.headers.map(String) : []
  const rows = Array.isArray(data.rows) ? data.rows.filter(Array.isArray).map((row) => row.map(String)) : []
  const children = [
    ...(headers.length > 0 ? [{ type: "tr", children: headers.map((cell) => ({ type: "th", children: textChildren(cell) })) }] : []),
    ...rows.map((row) => ({ type: "tr", children: row.map((cell) => ({ type: "td", children: textChildren(cell) })) })),
  ]
  return {
    id,
    type: "table",
    ...label,
    children,
    ...(typeof data.caption === "string" ? { caption: data.caption } : {}),
    ...(typeof data.variant === "string" ? { variant: data.variant } : {}),
  }
}

function createListNodes(id: string, label: TemplateLabel, data: Record<string, unknown>): TemplatePlateNode[] {
  const style = data.ordered ? "decimal" : "disc"
  const items = Array.isArray(data.items) ? data.items : []
  if (items.length === 0) {
    return [{ id, type: "p", ...label, indent: 1, listStyleType: style, children: textChildren("") }]
  }
  return items.map((item, index) => ({
    id: `${id}-${index + 1}`,
    type: "p",
    ...label,
    indent: 1,
    listStyleType: style,
    children: textChildren(item),
  }))
}

export function createTemplateContent(templateId: string, seeds: TemplateNodeSeed[]): Value {
  return seeds.flatMap((seed, index) => {
    const data = seed.overrides ?? {}
    const id = `${templateId}-${index + 1}`
    const label = seed.name ? { label: seed.name } : {}
    switch (seed.type) {
      case "heading": return { id, type: `h${data.level ?? 1}`, ...label, children: textChildren(data.text) }
      case "section": return createSectionNodes(id, label, data)
      case "code": return { id, type: "code_block", ...label, lang: String(data.language ?? "text"), children: String(data.code ?? "").split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }
      case "table": return createTableNode(id, label, data)
      case "blockquote": return { id, type: "blockquote", ...label, children: [{ type: "p", children: [{ text: String(data.quote ?? "") }] }] }
      case "callout": {
        const parsed = parseTemplateMarkdown(String(data.content ?? ""))
        return { id, type: "callout", ...label, variant: data.variant, ...(typeof data.icon === "string" ? { icon: data.icon } : {}), children: parsed.length ? parsed : [{ type: "p", children: [{ text: "" }] }] }
      }
      case "list": return createListNodes(id, label, data)
      case "toc": return { id, type: "toc", ...label, title: String(data.title ?? "Table of Contents"), children: [{ text: "" }] }
      case "mermaid": return { id, type: "mermaid", ...label, source: String(data.source ?? ""), caption: data.caption, children: [{ text: "" }] }
      case "math": return { id, type: "equation", ...label, texExpression: String(data.equation ?? ""), children: [{ text: "" }] }
      case "barchart":
      case "chart": return { id, type: "barchart", ...label, title: String(data.title ?? ""), labels: Array.isArray(data.labels) ? data.labels.map(String) : [], datasets: Array.isArray(data.datasets) ? data.datasets : [], caption: data.caption, children: [{ text: "" }] }
      case "drawing": return { id, type: "drawing", ...label, strokes: Array.isArray(data.strokes) ? data.strokes : [], caption: data.caption, children: [{ text: "" }] }
      case "img":
      case "image": return {
        id,
        type: "img",
        ...label,
        url: typeof data.url === "string" ? data.url : "",
        ...(typeof data.caption === "string" ? { caption: [{ text: data.caption }] } : {}),
        width: data.width,
        children: [{ text: "" }],
      }
      case "hr": return { id, type: "hr", ...label, children: [{ text: "" }] }
      case "pagebreak": return { id, type: "pagebreak", ...label, children: [{ text: "" }] }
      default: throw new Error(`Unsupported template seed type: ${seed.type}`)
    }
  }) as Value
}

/** Convert built-in template declarations directly to Plate persistence nodes. */
export function templateToPlateValue(template: TemplateDefinition): Value {
  return template.content.map((node) => structuredClone(node)) as Value
}
