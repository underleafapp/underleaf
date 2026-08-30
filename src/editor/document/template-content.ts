import type { Value } from "platejs"
import type { TemplateDefinition } from "@/types/template"

export interface TemplateNodeSeed {
  type: string
  name?: string
  overrides?: Record<string, unknown>
}

export function createTemplateContent(templateId: string, seeds: TemplateNodeSeed[]): Value {
  return seeds.map((seed, index) => {
    const data = seed.overrides ?? {}
    const id = `${templateId}-${index + 1}`
    const label = seed.name ? { label: seed.name } : {}
    switch (seed.type) {
      case "heading": return { id, type: `h${data.level ?? 1}`, ...label, children: [{ text: String(data.text ?? "") }] }
      case "code": return { id, type: "code_block", ...label, lang: String(data.language ?? "text"), children: String(data.code ?? "").split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })) }
      case "table": return { id, type: "table", ...label, children: [
        ...(((data.headers as string[] | undefined) ?? []).length ? [{ type: "tr", children: ((data.headers as string[]) ?? []).map((cell) => ({ type: "th", children: [{ text: cell }] })) }] : []),
        ...(((data.rows as string[][] | undefined) ?? []).map((row) => ({ type: "tr", children: row.map((cell) => ({ type: "td", children: [{ text: cell }] })) }))),
      ] }
      case "blockquote": return { id, type: "blockquote", ...label, children: [{ type: "p", children: [{ text: String(data.quote ?? "") }] }] }
      case "callout": return { id, type: "callout", ...label, variant: data.variant, children: [{ type: "p", children: [{ text: String(data.content ?? "") }] }] }
      case "list": return { id, type: "p", ...label, listStyleType: data.ordered ? "decimal" : "disc", children: [{ text: ((data.items as string[] | undefined) ?? []).join("\n") }] }
      case "toc": return { id, type: "toc", ...label, title: String(data.title ?? "Table of Contents"), children: [{ text: "" }] }
      case "mermaid": return { id, type: "mermaid", ...label, source: String(data.source ?? ""), caption: data.caption, children: [{ text: "" }] }
      case "math": return { id, type: "equation", ...label, texExpression: String(data.equation ?? ""), children: [{ text: "" }] }
      case "hr": return { id, type: "hr", ...label, children: [{ text: "" }] }
      case "pagebreak": return { id, type: "pagebreak", ...label, children: [{ text: "" }] }
      default: return { id, type: "p", ...label, children: [{ text: String(data.content ?? data.heading ?? data.title ?? "") }] }
    }
  }) as Value
}

/** Convert built-in template declarations directly to Plate persistence nodes. */
export function templateToPlateValue(template: TemplateDefinition): Value {
  return template.content.map((node) => structuredClone(node)) as Value
}
