import type { Value } from "platejs"
import type { TemplateDefinition } from "@/types/template"
import { markdownToPlateNodes } from "./template-markdown"

export interface TemplateNodeSeed {
  type: string
  name?: string
  overrides?: Record<string, unknown>
}

export function createTemplateContent(templateId: string, seeds: TemplateNodeSeed[]): Value {
  return seeds.flatMap((seed, index) => {
    const data = seed.overrides ?? {}
    const id = `${templateId}-${index + 1}`
    const label = seed.name ? { label: seed.name } : {}
    switch (seed.type) {
      case "heading": return { id, type: `h${data.level ?? 1}`, ...label, children: [{ text: String(data.text ?? "") }] }
      case "section": {
        const heading = String(data.heading ?? data.title ?? "")
        const body = String(data.content ?? "")
        const nodes: Array<Record<string, unknown>> = []
        if (heading) nodes.push({ id: `${id}-heading`, type: `h${data.level ?? 1}`, ...label, children: [{ text: heading }] })
        if (body || nodes.length === 0) nodes.push({ id: `${id}-body`, type: "p", ...label, children: [{ text: body }] })
        return nodes
      }
      case "code": return { id, type: "code_block", ...label, lang: String(data.language ?? "text"), children: String(data.code ?? "").split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }
      case "table": return { id, type: "table", ...label, children: [
        ...(((data.headers as string[] | undefined) ?? []).length ? [{ type: "tr", children: ((data.headers as string[]) ?? []).map((cell) => ({ type: "th", children: [{ text: cell }] })) }] : []),
        ...(((data.rows as string[][] | undefined) ?? []).map((row) => ({ type: "tr", children: row.map((cell) => ({ type: "td", children: [{ text: cell }] })) }))),
      ], ...(typeof data.caption === "string" ? { caption: data.caption } : {}), ...(typeof data.variant === "string" ? { variant: data.variant } : {}) }
      case "blockquote": return { id, type: "blockquote", ...label, children: [{ type: "p", children: [{ text: String(data.quote ?? "") }] }] }
      case "callout": {
        const parsed = markdownToPlateNodes(String(data.content ?? ""), `${id}-content`)
        return { id, type: "callout", ...label, variant: data.variant, ...(typeof data.icon === "string" ? { icon: data.icon } : {}), children: parsed.length ? parsed : [{ type: "p", children: [{ text: "" }] }] }
      }
      case "list": {
        const style = data.ordered ? "decimal" : "disc"
        const items = (data.items as string[] | undefined) ?? []
        return items.length
          ? items.map((item, itemIndex) => ({ id: `${id}-${itemIndex + 1}`, type: "p", ...label, indent: 1, listStyleType: style, children: [{ text: String(item) }] }))
          : [{ id, type: "p", ...label, indent: 1, listStyleType: style, children: [{ text: "" }] }]
      }
      case "toc": return { id, type: "toc", ...label, title: String(data.title ?? "Table of Contents"), children: [{ text: "" }] }
      case "mermaid": return { id, type: "mermaid", ...label, source: String(data.source ?? ""), caption: data.caption, children: [{ text: "" }] }
      case "math": return { id, type: "equation", ...label, texExpression: String(data.equation ?? ""), children: [{ text: "" }] }
      case "barchart":
      case "chart": return { id, type: "barchart", ...label, title: String(data.title ?? ""), labels: Array.isArray(data.labels) ? data.labels.map(String) : [], datasets: Array.isArray(data.datasets) ? data.datasets : [], caption: data.caption, children: [{ text: "" }] }
      case "definition": return { id, type: "definition", ...label, title: String(data.title ?? data.term ?? "Definition"), variant: data.variant, children: [{ type: "p", children: [{ text: String(data.definition ?? data.content ?? "") }] }] }
      case "problem": return { id, type: "problem", ...label, number: typeof data.number === "string" ? data.number : "", children: [
        { type: "problem_question", children: [{ type: "p", children: [{ text: String(data.question ?? "") }] }] },
        { type: "problem_solution", children: [{ type: "p", children: [{ text: String(data.solution ?? "") }] }] },
      ] }
      case "drawing": return { id, type: "drawing", ...label, strokes: Array.isArray(data.strokes) ? data.strokes : [], caption: data.caption, children: [{ text: "" }] }
      case "img":
      case "image": return { id, type: "img", ...label, url: typeof data.url === "string" ? data.url : "", caption: data.caption, width: data.width, children: [{ text: "" }] }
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
