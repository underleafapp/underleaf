import { resolveFontFamily } from "../fonts"
import { resolveVariables } from "../variables"
import type { TText, TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"
import { renderCite, renderRef } from "./render-references"
import { unknownMathIdentifiers } from "./math-identifiers"

const VARIABLE_RE = /\{\{([a-zA-Z0-9_.-]+)\}\}/g

export function applyVariables(text: string, variables: TypstRenderContext["variables"]): string {
  if (!text.includes("{{")) return text
  return text.replace(VARIABLE_RE, (match, key: string) => {
    const found = variables.find((v) => v.key === key)
    return found ? found.value : match
  })
}

function applyContextVariables(text: string, ctx: TypstRenderContext): string {
  return ctx.variableContext ? resolveVariables(text, ctx.variableContext) : applyVariables(text, ctx.variables)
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
  text = typstWriter.raw(text)
  const ticks = "`".repeat(escapeRawBackticks(text))
  const leadPad = text.startsWith("`") ? " " : ""
  const trailPad = text.endsWith("`") ? " " : ""
  return `${ticks}${leadPad}${text}${trailPad}${ticks}`
}

type Marks = Partial<Record<"bold" | "italic" | "underline" | "strikethrough" | "highlight" | "subscript" | "superscript" | "kbd", boolean>>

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
    case "subscript":
      return `#sub[${inner}]`
    case "superscript":
      return `#super[${inner}]`
    case "kbd":
      return `#box(stroke: 0.5pt + luma(170), radius: 2pt, inset: (x: 2pt, y: 0.5pt))[${inner}]`
  }
}

const MARK_ORDER = ["bold", "italic", "underline", "strikethrough", "highlight", "subscript", "superscript", "kbd"] as const

function footnoteReference(identifier: string, content: string, ctx: TypstRenderContext): string {
  if (!identifier || !ctx.footnoteLabels) return `#footnote[${content}]`
  const existing = ctx.footnoteLabels.get(identifier)
  if (existing) return `#footnote(<${existing}>)`
  const label = `underleaf-note-${ctx.footnoteLabels.size + 1}`
  ctx.footnoteLabels.set(identifier, label)
  return `#footnote[${content}] <${label}>`
}

function safeTextSize(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 200) return `${value}pt`
  if (typeof value !== "string") return undefined
  const size = value.trim()
  const match = size.match(/^(\d+(?:\.\d+)?)(pt|px|em|mm|cm|in|%)$/)
  if (!match) return undefined
  if (match[2] === "px") return `${(Number(match[1]) * 0.75).toFixed(2).replace(/\.00$/, "")}pt`
  return size
}

function wrapTextStyle(inner: string, leaf: TText, ctx: TypstRenderContext): string {
  const record = leaf as Record<string, unknown>
  const color = typstWriter.color(record.color)
  const backgroundColor = typstWriter.color(record.backgroundColor)
  const fontSize = safeTextSize(record.fontSize)
  const fontFamily = typeof record.fontFamily === "string" ? resolveFontFamily(record.fontFamily) : undefined
  if (typeof record.color === "string" && !color) ctx.diagnostics.push({ severity: "warning", message: "Invalid text color was ignored." })
  if (typeof record.backgroundColor === "string" && !backgroundColor) ctx.diagnostics.push({ severity: "warning", message: "Invalid text background color was ignored." })
  if (record.fontSize !== undefined && record.fontSize !== null && record.fontSize !== "" && !fontSize) {
    ctx.diagnostics.push({ severity: "warning", message: "Invalid text font size was ignored." })
  }
  if (typeof record.fontFamily === "string" && record.fontFamily.trim() && !fontFamily) {
    ctx.diagnostics.push({ severity: "warning", message: "Unknown text font family was ignored." })
  }

  if (color) inner = `#text(fill: rgb("${color}"))[${inner}]`
  if (backgroundColor) inner = `#highlight(fill: rgb("${backgroundColor}"))[${inner}]`
  if (fontSize) inner = `#text(size: ${fontSize})[${inner}]`
  if (fontFamily) inner = `#text(font: "${typstWriter.string(fontFamily)}")[${inner}]`
  if (record.fontWeight === "bold" || record.fontWeight === 600 || record.fontWeight === 700) {
    inner = `#strong[${inner}]`
  }
  return inner
}

function renderLeaf(leaf: TText, ctx: TypstRenderContext): string {
  const text = applyContextVariables(typeof leaf.text === "string" ? leaf.text : "", ctx)
  const record = leaf as Record<string, unknown>
  const marks = MARK_ORDER.filter((m) => record[m] === true)
  // A Slate soft break is meaningful editor content. Typst treats a raw
  // markup newline as whitespace, so make the break explicit before marks
  // or scoped text styles wrap it.
  let inner = leaf.code ? rawInline(text) : typstWriter.text(text).replace(/\n/g, "#linebreak()")
  for (let i = marks.length - 1; i >= 0; i--) {
    inner = wrapMark(marks[i], inner)
  }
  return wrapTextStyle(inner, leaf, ctx)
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
        const rawUrl = typeof node.url === "string" ? node.url : ""
        const url = typstWriter.url(rawUrl)
        if (rawUrl.trim() && !url) {
          ctx.diagnostics.push({ severity: "warning", message: "Unsafe link URL was rendered as plain text." })
        }
        const label = serializeInline(node.children as unknown[], ctx)
        out += url ? `#link("${typstWriter.string(url)}")[${label}]` : label
        break
      }
      case "inline_equation": {
        const tex = typeof node.texExpression === "string" ? node.texExpression : ""
        if (tex.trim()) {
          const converted = convertLatexMathSafely(tex)
          if (converted) {
            out += converted.includes("//") ? `$ ${converted.replace(/\/\/[^\n]*/g, "").trim()} $` : `$${converted}$`
          } else {
            out += typstWriter.text(tex)
          }
        }
        break
      }
      case "ref":
        out += renderRef(node, ctx)
        break
      case "cite":
        out += renderCite(node, ctx)
        break
      case "date": {
        const dateStr = typeof node.date === "string" ? node.date : typeof node.rawDate === "string" ? node.rawDate : ""
        out += dateStr ? typstWriter.text(dateStr) : serializeInline((node.children ?? []) as unknown[], ctx)
        break
      }
      case "footnote": {
        const identifier = typeof node.identifier === "string" ? node.identifier : ""
        const definition = identifier ? ctx.footnotes.get(identifier) : undefined
        const inner = definition ?? serializeInline((node.children ?? []) as unknown[], ctx)
        if (!identifier) {
          ctx.diagnostics.push({ severity: "warning", message: "Footnote reference without an identifier was rendered with its fallback content." })
        } else if (definition === undefined) {
          ctx.diagnostics.push({ severity: "warning", message: `Footnote reference ${identifier} has no definition.` })
        }
        out += footnoteReference(identifier, inner || typstWriter.text(identifier) || "Missing footnote", ctx)
        break
      }
      case "footnoteReference": {
        const identifier = typeof node.identifier === "string" ? node.identifier : ""
        const definition = identifier ? ctx.footnotes.get(identifier) : undefined
        if (!identifier) {
          ctx.diagnostics.push({ severity: "warning", message: "Footnote reference without an identifier was rendered with a visible fallback." })
        } else if (definition === undefined) {
          ctx.diagnostics.push({ severity: "warning", message: `Footnote reference ${identifier} has no definition.` })
        }
        out += footnoteReference(identifier, definition || typstWriter.text(identifier) || "Missing footnote", ctx)
        break
      }
      case "footnoteInput": {
        ctx.diagnostics.push({ severity: "warning", message: "An editor-only footnote input was found during PDF export." })
        out += `#text(fill: luma(120))[${typstLabel("Footnote input")}]`
        break
      }
      default:
        if (typeof node.type === "string") {
          ctx.diagnostics.push({ severity: "warning", message: `Inline node type ${node.type} has no Typst mapping; its children were preserved.` })
          out += `#text(fill: luma(115), size: 8pt)[${typstWriter.text(`Unsupported inline ${node.type}`)}]`
        }
        out += serializeInline((node.children ?? []) as unknown[], ctx)
    }
  }
  return out
}

function typstLabel(label: string): string {
  return typstWriter.text(label)
}

// Re-exported here so every renderer shares one conversion entry point.
import { convertLatexToTypstMath } from "./markdown-math"
/**
 * Rewrite common commands the converter does not know into equivalents it
 * does, so they render instead of falling back to raw source.
 */
const LATEX_REWRITES: ReadonlyArray<[RegExp, string]> = [
  [/\\[lr]Vert\b/g, "\\|"],
  [/\\[lr]vert\b/g, "|"],
  [/\\stackrel\b/g, "\\overset"],
  [/\\xrightarrow\s*\{([^{}]*)\}/g, "\\overset{$1}{\\longrightarrow}"],
  [/\\xleftarrow\s*\{([^{}]*)\}/g, "\\overset{$1}{\\longleftarrow}"],
]

function normalizeLatexForConversion(tex: string): string {
  let out = tex
  for (const [pattern, replacement] of LATEX_REWRITES) out = out.replace(pattern, replacement)
  return out
}

export function convertLatexMathSafely(tex: string): string {
  const converted = convertLatexToTypstMath(normalizeLatexForConversion(tex)).trim()
  if (!converted || /[`\uFFFD]/.test(converted) || /#(?!(?:none|center|box)\b)/.test(converted)) return ""

  const stack: string[] = []
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" }
  // Brackets inside strings, e.g. mat(delim: "[", …), are not structure.
  for (const char of converted.replace(/"(?:[^"\\]|\\.)*"/g, '""')) {
    if (char === "(" || char === "[" || char === "{") stack.push(char)
    if (char in pairs) {
      const popped = stack.pop()
      if (!popped) return ""
      if (char === "}" && popped !== "{") return ""
      // Allow mathematical half-open intervals such as (0, 1] or [0, 1)
      if ((char === ")" || char === "]") && popped !== "(" && popped !== "[") return ""
    }
  }
  if (stack.length > 0) return ""
  if (/(?<!\^)[+*/=^:]\s*$/.test(converted)) return ""
  // An unknown name such as `lVert` would fail the whole document's compile.
  if (unknownMathIdentifiers(converted).length > 0) return ""
  return converted
}
