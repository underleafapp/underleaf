import { escapeTypst, escapeTypstString, sanitizeTypstText } from "@/lib/templates/escape-typst"
import type { TText, TypstRenderContext } from "./types"

const VARIABLE_RE = /\{\{(\w+)\}\}/g

export function applyVariables(text: string, variables: TypstRenderContext["variables"]): string {
  if (!text.includes("{{")) return text
  return text.replace(VARIABLE_RE, (match, key: string) => {
    const found = variables.find((v) => v.key === key)
    return found ? found.value : match
  })
}

function escapeRawBackticks(text: string): number {
  let longest = 0
  let run = 0
  for (const ch of text) {
    if (ch === "`") {
      run++
      longest = Math.max(longest, run)
    } else {
      run = 0
    }
  }
  return longest + 1
}

function rawInline(text: string): string {
  text = sanitizeTypstText(text)
  const ticks = "`".repeat(escapeRawBackticks(text))
  return `${ticks}${text}${ticks}`
}

type Marks = Partial<Record<"bold" | "italic" | "underline" | "strikethrough" | "highlight", boolean>>

function wrapMark(mark: keyof Marks, inner: string): string {
  switch (mark) {
    case "bold":
      return `#strong[${inner}]`
    case "italic":
      return `#emph[${inner}]`
    case "underline":
      return `#underline[${inner}]`
    case "strikethrough":
      return `#strike[${inner}]`
    case "highlight":
      return `#highlight[${inner}]`
  }
}

const MARK_ORDER = ["bold", "italic", "underline", "strikethrough", "highlight"] as const

function renderLeaf(leaf: TText, ctx: TypstRenderContext): string {
  const text = applyVariables(typeof leaf.text === "string" ? leaf.text : "", ctx.variables)
  const marks = MARK_ORDER.filter((m) => (leaf as Record<string, unknown>)[m] === true)
  let inner = leaf.code ? rawInline(text) : escapeTypst(text)
  for (let i = marks.length - 1; i >= 0; i--) {
    inner = wrapMark(marks[i], inner)
  }
  return inner
}

/**
 * Serialize Slate inline content (text leaves plus inline elements like
 * links and inline equations) directly to Typst — no Markdown intermediary.
 */
export function serializeInline(children: unknown[] | undefined, ctx: TypstRenderContext): string {
  let out = ""
  for (const child of Array.isArray(children) ? children : []) {
    if (child === null || child === undefined) continue
    const node = child as Record<string, unknown>
    if ("text" in node) {
      out += renderLeaf(node as TText, ctx)
      continue
    }
    switch (node.type) {
      case "a": {
        const url = typeof node.url === "string" ? node.url : ""
        out += `#link("${escapeTypstString(url)}")[${serializeInline(node.children as unknown[], ctx)}]`
        break
      }
      case "inline_equation": {
        const tex = typeof node.texExpression === "string" ? node.texExpression : ""
        if (tex.trim()) {
          const converted = convertLatexMathSafely(tex)
          out += converted ? `$${converted}$` : escapeTypst(tex)
        }
        break
      }
      case "date": {
        const dateStr = typeof node.date === "string" ? node.date : typeof node.rawDate === "string" ? node.rawDate : ""
        out += dateStr ? escapeTypst(dateStr) : serializeInline((node.children ?? []) as unknown[], ctx)
        break
      }
      case "footnote":
      case "footnote_reference": {
        const inner = serializeInline((node.children ?? []) as unknown[], ctx) || (typeof node.identifier === "string" ? node.identifier : "")
        out += `#footnote[${inner}]`
        break
      }
      default:
        out += serializeInline((node.children ?? []) as unknown[], ctx)
    }
  }
  return out
}

// Re-exported here so every renderer shares one conversion entry point.
import { convertLatexToTypstMath } from "@/lib/templates/markdown"
export function convertLatexMathSafely(tex: string): string {
  const converted = convertLatexToTypstMath(tex).trim()
  if (!converted || /[`#\uFFFD]/.test(converted)) return ""

  const stack: string[] = []
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" }
  for (const char of converted) {
    if (char === "(" || char === "[" || char === "{") stack.push(char)
    if (char in pairs && stack.pop() !== pairs[char]) return ""
  }
  if (stack.length > 0) return ""
  if (/[+*/=<>^_,|:]\s*$/.test(converted)) return ""
  return converted
}
