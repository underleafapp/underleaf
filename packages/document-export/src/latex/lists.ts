import { guardStart } from "./escape"
import { LatexContext, type Rec } from "./context"
import { serializeInline } from "./inline"

/** LaTeX nests each list kind at most four deep. */
const MAX_DEPTH = 4
const COUNTER = ["enumi", "enumii", "enumiii", "enumiv"] as const
const ORDERED_LABEL: Readonly<Record<string, string>> = {
  "lower-alpha": "\\alph*.", "upper-alpha": "\\Alph*.", "lower-roman": "\\roman*.", "upper-roman": "\\Roman*.",
}

export function isListItem(node: Rec): boolean {
  return node.type === "p" && typeof node.listStyleType === "string"
}

interface Kind { ordered: boolean; label?: string; todo: boolean }

function kindOf(style: string): Kind {
  if (style === "decimal") return { ordered: true, todo: false }
  if (style in ORDERED_LABEL) return { ordered: true, label: ORDERED_LABEL[style], todo: false }
  return { ordered: false, todo: style === "todo" }
}

/** Plate stores a list as consecutive indented paragraphs; this rebuilds the nested `itemize`/`enumerate` structure. */
export function serializeList(ctx: LatexContext, items: readonly Rec[]): string {
  const lines: string[] = []
  const stack: Kind[] = []
  const pad = (depth: number) => "  ".repeat(depth)
  const close = () => {
    const kind = stack.pop()!
    lines.push(`${pad(stack.length)}\\end{${kind.ordered ? "enumerate" : "itemize"}}`)
  }
  for (const item of items) {
    const requested = typeof item.indent === "number" && Number.isFinite(item.indent) ? Math.max(1, Math.trunc(item.indent)) : 1
    if (requested > MAX_DEPTH) ctx.warn("latex-list-depth", `A list is nested ${requested} levels deep; LaTeX allows ${MAX_DEPTH}, so deeper items were moved up to level ${MAX_DEPTH}.`, typeof item.id === "string" ? item.id : undefined)
    const level = Math.min(requested, MAX_DEPTH)
    const kind = kindOf(String(item.listStyleType))
    while (stack.length > level) close()
    if (stack.length === level && stack[level - 1]!.ordered !== kind.ordered) close()
    while (stack.length < level) {
      const depth = stack.length
      stack.push(kind)
      if (kind.label) ctx.use("enumitem")
      const options = kind.ordered && kind.label ? `[label=${kind.label}]` : ""
      lines.push(`${pad(depth)}\\begin{${kind.ordered ? "enumerate" : "itemize"}}${options}`)
      const start = typeof item.listStart === "number" && Number.isInteger(item.listStart) ? item.listStart : 1
      if (kind.ordered && depth === level - 1 && start > 1) lines.push(`${pad(depth + 1)}\\setcounter{${COUNTER[depth]}}{${start - 1}}`)
    }
    const text = serializeInline(ctx, Array.isArray(item.children) ? item.children : [], { blockId: typeof item.id === "string" ? item.id : undefined })
    const marker = kind.todo ? `[$${item.checked === true ? "\\boxtimes" : "\\square"}$] ` : " "
    lines.push(`${pad(level)}\\item${marker}${guardStart(text)}`.trimEnd())
  }
  while (stack.length > 0) close()
  return lines.join("\n")
}
